import { readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { googleCopies, type CalendarWriter } from "./googleCopy.server";
import { personalGoogle, reconciler, type PersonalGoogle } from "./personalGoogle.server";
import { googleFreeBusy } from "./freeBusy.server";
import { pruneDraft } from "./inviteDraft.server";
import { currentAlternatives } from "./alternatives";
import { recentActivity } from "./activity";
import { validSession } from "./ownerSession.server";
import { checkedStore } from "./checkedStore.server";
import { dirname, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { freshState, type CalendarState } from "./model";
import { dayAt, iso, validZone } from "./time";

// A single Anveio scheduling workspace. Each resource has its own row.
// Reads see one committed snapshot. Writers serialize BEFORE reading so a
// second replica rechecks eligibility after a concurrent claim commits.
// Keep the image bytes out of availability snapshots. The row and its metadata
// are added or retired by the same transaction.
export interface MediaWrite {
  id: string;
  bytes: Uint8Array;
}
// A snapshot is immutable and includes only committed resource data.
// Access, time windows and provider results are evaluated for every call.
// Use false for a disposable working copy (e.g. waitlist expiry), true for
// a write, or "snapshot" for a pure read with no mutations.
export type Access = boolean | "snapshot";
export interface Store {
  media(id: string): Promise<Uint8Array | undefined>;
  run<T>(mode: Access, fn: (state: CalendarState) => T, media?: MediaWrite): Promise<T>;
  close(): Promise<void>;
}
type Row = { kind: string; id: string; body: string };
function serialize(s: CalendarState): Row[] {
  const rows = [{ kind: "profile", id: "owner", body: JSON.stringify(s.profile) }];
  for (const [kind, list] of Object.entries(s)) {
    if (kind === "profile") continue;
    for (const item of list as { id?: string; uid?: string; key?: string }[]) {
      const id = item.id ?? item.uid ?? item.key;
      if (!id) throw new Error("Missing resource identifier");
      rows.push({ kind, id, body: JSON.stringify(item) });
    }
  }
  return rows;
}
const rowKey = (r: Row) => r.kind + "/" + r.id;
const kinds = Object.keys(freshState());
function decode(rows: Row[], parse: (r: Row) => unknown = (r) => JSON.parse(r.body)) {
  const data: Record<string, unknown> = {};
  for (const k of kinds) data[k] = [];
  for (const row of rows) {
    const { kind } = row;
    if (kind === "profile") data.profile = parse(row);
    else if (Object.hasOwn(data, kind)) (data[kind] as unknown[]).push(parse(row));
    else throw new Error("Unrecognized Calendar schema");
  }
  if (Array.isArray(data.profile)) throw new Error("Missing calendar profile");
  return data as unknown as CalendarState;
}

// Only parsed JSON can enter the cache. Do not retain handlers, HTTP
// responses, user eligibility decisions or the bytes of any uploaded file.
function freeze(value: unknown) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const item of Object.values(value)) freeze(item);
  Object.freeze(value);
}
class Snapshot {
  private rows = new Map<string, { body: string; value: unknown }>();
  private entry: { stamp: string | number; state: CalendarState } | undefined;
  lookup(stamp: string | number) {
    return this.entry?.stamp === stamp ? this.entry.state : undefined;
  }
  load(stamp: string | number, rows: Row[]) {
    // Keep at most one size-limited workspace in memory. A different
    // revision always reloads the entire committed row set. Reuse an
    // individual frozen value only if the source text still matches.
    const max = 16 * 1024 * 1024;
    if (rows.reduce((size, r) => size + Buffer.byteLength(r.body), 0) > max) {
      this.clear();
      const state = decode(rows);
      freeze(state);
      return state;
    }
    const parsed = new Map<string, { body: string; value: unknown }>();
    const state = decode(rows, (r) => {
      const key = rowKey(r),
        old = this.rows.get(key);
      const entry = old?.body === r.body ? old : { body: r.body, value: JSON.parse(r.body) };
      parsed.set(key, entry);
      return entry.value;
    });
    freeze(state);
    this.entry = { stamp, state };
    this.rows = parsed;
    return state;
  }
  invalidate() {
    this.entry = undefined;
  }
  clear() {
    this.invalidate();
    this.rows.clear();
  }
}
function apply<T>(rows: Row[], fn: (state: CalendarState) => T) {
  const state = decode(rows);
  return { value: fn(state), state };
}
function diff(rows: Row[], s: CalendarState) {
  const old = new Map(rows.map((r) => [rowKey(r), r]));
  const changed: Row[] = [];
  for (const row of serialize(s)) {
    const key = rowKey(row);
    if (old.get(key)?.body !== row.body) changed.push(row);
    old.delete(key);
  }
  return { changed, deleted: Array.from(old.values()) };
}
const schema =
  "CREATE TABLE IF NOT EXISTS anveio_calendar_v1 (kind text NOT NULL, id text NOT NULL, body text NOT NULL, PRIMARY KEY(kind,id))";
const mediaSchema = (type: "BLOB" | "bytea") =>
  "CREATE TABLE IF NOT EXISTS anveio_calendar_media_v1 (id text PRIMARY KEY, body " +
  type +
  " NOT NULL)";
const upsert =
  "INSERT INTO anveio_calendar_v1 (kind,id,body) VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body";

export function sqliteStore(file: string, zone = "UTC"): Store {
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;" + schema + ";" + mediaSchema("BLOB"),
  );
  const getImage = db.prepare("SELECT body FROM anveio_calendar_media_v1 WHERE id=?");
  const addImage = db.prepare("INSERT INTO anveio_calendar_media_v1(id,body) VALUES (?,?)");
  const delImage = db.prepare("DELETE FROM anveio_calendar_media_v1 WHERE id=?");
  const set = db.prepare(upsert);
  const del = db.prepare("DELETE FROM anveio_calendar_v1 WHERE kind=? AND id=?");
  const read = db.prepare("SELECT kind,id,body FROM anveio_calendar_v1");
  const cache = new Snapshot();
  // data_version changes for commits by other connections only. Explicitly
  // drop the cache on this connection's own commits as well.
  const revision = db.prepare("PRAGMA data_version");
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!read.get()) for (const r of serialize(freshState(zone))) set.run(r.kind, r.id, r.body);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  return {
    async media(id) {
      return getImage.get(id)?.body as Uint8Array | undefined;
    },
    async run(mode, fn, media) {
      if (mode === "snapshot") {
        const stamp = Number(revision.get()!.data_version);
        const state = cache.lookup(stamp) ?? cache.load(stamp, read.all() as unknown as Row[]);
        return fn({ ...state });
      }
      const write = mode === true;
      if (write) db.exec("BEGIN IMMEDIATE");
      try {
        const rows = read.all() as unknown as Row[];
        const { value, state } = apply(rows, fn);
        if (write) {
          const { changed, deleted } = diff(rows, state);
          for (const r of deleted) {
            del.run(r.kind, r.id);
            if (r.kind === "eventMedia" || r.kind === "profileImages") delImage.run(r.id);
          }
          if (media) addImage.run(media.id, media.bytes);
          for (const r of changed) set.run(r.kind, r.id, r.body);
          db.exec("COMMIT");
          cache.invalidate();
        }
        return value;
      } catch (error) {
        if (write) db.exec("ROLLBACK");
        throw error;
      }
    },
    async close() {
      cache.clear();
      db.close();
    },
  };
}
// This stamp changes in the same transaction as each resource write,
// including bulk operations or updates by a second process. A statement
// trigger keeps this true even for an older writer that has no local cache.
// Increment the stored value itself. A copied database can already carry
// the next transaction ID of its new cluster, hiding the first change.
// Decimal text also accepts revision values written by the original schema.
async function installRevision(tx: postgres.TransactionSql) {
  await tx`create table if not exists anveio_calendar_revision_v1 (
    singleton boolean primary key check (singleton), stamp text not null
  )`;
  await tx`insert into anveio_calendar_revision_v1 values(true,'0')
    on conflict do nothing`;
  await tx`create or replace function anveio_calendar_changed_v1()
    returns trigger language plpgsql set search_path from current as $change$
    begin
      update anveio_calendar_revision_v1 set stamp=(stamp::numeric + 1)::text
        where singleton;
      return null;
    end;
    $change$`;
  await tx`create or replace trigger anveio_calendar_changed_v1
    after insert or update or delete or truncate on anveio_calendar_v1
    for each statement execute function anveio_calendar_changed_v1()`;
}

export async function postgresStore(db: postgres.Sql, zone = "UTC"): Promise<Store> {
  const cache = new Snapshot();
  let pending: { stamp: string; task: Promise<CalendarState> } | undefined;
  async function snapshot() {
    const [head] = await db<
      { stamp: string }[]
    >`select stamp from anveio_calendar_revision_v1 where singleton`;
    if (!head) throw Error("Missing calendar revision");
    const saved = cache.lookup(head.stamp);
    if (saved) return saved;
    // Collapse concurrent cold reads of the same version. Never let a
    // previous request share its result across a different commit.
    if (pending?.stamp === head.stamp) return pending.task;
    const task = readVersion();
    pending = { stamp: head.stamp, task };
    try {
      return await task;
    } finally {
      if (pending?.task === task) pending = undefined;
    }
  }
  async function readVersion() {
    // A commit can race the check above. Read the actual revision with the
    // resource rows in a single statement to label this version precisely.
    const rows = await db<(Row & { stamp: string })[]>`select kind,id,body,stamp
      from anveio_calendar_v1 cross join anveio_calendar_revision_v1 where singleton`;
    if (!rows[0]) throw Error("Missing calendar profile");
    return cache.load(rows[0].stamp, rows);
  }
  await db.begin("isolation level read committed", async (tx) => {
    await tx`select pg_advisory_xact_lock(142112,1)`;
    await tx.unsafe(schema);
    await tx.unsafe(mediaSchema("bytea"));
    await installRevision(tx);
    if (!(await tx`select 1 from anveio_calendar_v1 limit 1`).length) {
      for (const r of serialize(freshState(zone)))
        await tx`insert into anveio_calendar_v1 (kind,id,body) values (${r.kind},${r.id},${r.body})`;
    }
  });
  return {
    async media(id) {
      return (
        await db<{ body: Buffer }[]>`SELECT body FROM anveio_calendar_media_v1 WHERE id=${id}`
      )[0]?.body;
    },
    async run<T>(mode: Access, fn: (state: CalendarState) => T, media?: MediaWrite): Promise<T> {
      if (mode === "snapshot") return fn({ ...(await snapshot()) });
      if (!mode)
        return apply(await db<Row[]>`select kind,id,body from anveio_calendar_v1`, fn).value;
      const result = await db.begin("isolation level read committed", async (tx) => {
        // At READ COMMITTED the second statement reads the winning state.
        await tx`select pg_advisory_xact_lock(142112,1)`;
        const rows = await tx<Row[]>`select kind,id,body from anveio_calendar_v1`;
        const { state, value } = apply(rows, fn);
        const { changed, deleted } = diff(rows, state);
        for (const r of deleted) {
          await tx`delete from anveio_calendar_v1 where kind=${r.kind} and id=${r.id}`;
          if (r.kind === "eventMedia" || r.kind === "profileImages")
            await tx`DELETE FROM anveio_calendar_media_v1 WHERE id=${r.id}`;
        }
        if (media)
          await tx`INSERT INTO anveio_calendar_media_v1(id,body) VALUES (${media.id},${Buffer.from(media.bytes)})`;
        for (const r of changed)
          await tx`insert into anveio_calendar_v1 (kind,id,body) values (${r.kind},${r.id},${r.body}) on conflict(kind,id) do update set body=excluded.body`;
        return { value };
      });
      return result.value;
    },
    async close() {
      cache.clear();
      await db.end({ timeout: 5 });
    },
  };
}
export function prune(s: CalendarState, now: number) {
  pruneDraft(s, now);
  // Retain enough history to suppress replaced dates in every home zone.
  const keepAfter = dayAt(iso(now).slice(0, 10), -3);
  s.travelSchedules = s.travelSchedules.filter((t) => t.endDate === null || t.endDate >= keepAfter);
  s.alternatives = currentAlternatives(s, now);
  s.activity = recentActivity(s, now);
  s.reservations = s.reservations.filter((r) => r.expiresAt > iso(now));
  s.holdRequests = s.holdRequests.filter((r) => r.until > iso(now));
  s.viewShares = s.viewShares.filter((item) => item.expiresAt > iso(now));
  s.ownerSessions = s.ownerSessions.filter((r) => validSession(r, now));
  s.inviteRequests = s.inviteRequests.filter((r) => r.until > iso(now));
  s.requests = s.requests.filter((r) => r.until > iso(now));
}
export type Environment = {
  store: Store;
  origin: string;
  local: boolean;
  tenantRoot?: true;
  google?: PersonalGoogle;
  organizerHash?: string;
  copies?: CalendarWriter;
  now?: () => number;
};
let pending: Promise<Environment | undefined> | undefined;
export function environment() {
  pending ??= open().catch((err: unknown) => {
    pending = undefined;
    throw err;
  });
  return pending;
}
async function open(): Promise<Environment | undefined> {
  const {
    ANVEIO_CALENDAR_LOCAL_DB: file,
    ANVEIO_CALENDAR_LOCAL_ORIGIN: origin,
    ANVEIO_CALENDAR_SQLITE_FILE: persistentFile,
    ANVEIO_CALENDAR_INGRESS: ingress,
    ANVEIO_CALENDAR_DATABASE_URL_FILE: dsnFile,
    ANVEIO_CALENDAR_OWNER_SHA256_FILE: hashFile,
    ANVEIO_CALENDAR_ZONE: zone = "UTC",
    ANVEIO_CALENDAR_GOOGLE_IDS_FILE: idsFile,
    ANVEIO_CALENDAR_GOOGLE_ACCESS_TOKEN_FILE: tokenFile,
    ANVEIO_CALENDAR_GOOGLE_COPY_ID_FILE: copyId,
    ANVEIO_CALENDAR_GOOGLE_COPY_TOKEN_FILE: copyToken,
  } = process.env;
  const grant = process.env.ANVEIO_PERSONAL_GOOGLE_FILE;
  if (grant !== undefined && (!isAbsolute(grant) || !persistentFile)) return;
  if (!validZone(zone)) return;
  // The dedicated, single-replica production deployment owns its encrypted
  // volume. It must never select the unauthenticated development workspace.
  if (persistentFile !== undefined || ingress !== undefined) {
    if (
      ingress !== "tenant-root" ||
      !persistentFile ||
      !isAbsolute(persistentFile) ||
      !hashFile ||
      !isAbsolute(hashFile) ||
      [file, origin, dsnFile, tokenFile, idsFile, copyId, copyToken].some((v) => v !== undefined)
    )
      return;
    const organizerHash = (await readFile(hashFile, "utf8")).trim();
    if (!/^[\da-f]{64}$/.test(organizerHash)) return;
    await mkdir(dirname(persistentFile), { recursive: true, mode: 0o700 });
    const google = grant ? personalGoogle(JSON.parse(await readFile(grant, "utf8"))) : undefined;
    const base = sqliteStore(persistentFile, zone);
    if (google) {
      const sync = reconciler(base, google, persistentFile + ".google");
      void sync();
      const timer = setInterval(() => void sync(), 20000);
      timer.unref();
      const shutdown = base.close.bind(base);
      base.close = () => {
        clearInterval(timer);
        return shutdown();
      };
    }
    return {
      ...(google ? { google } : {}),
      store: google ? checkedStore(base, google.read) : base,
      origin: "https://anveio.com",
      local: false,
      tenantRoot: true,
      organizerHash,
    };
  }
  if (file || origin) {
    if (
      dsnFile ||
      hashFile ||
      tokenFile !== undefined ||
      copyId !== undefined ||
      copyToken !== undefined ||
      idsFile !== undefined ||
      !file ||
      !isAbsolute(file) ||
      !origin ||
      !/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(origin)
    )
      return;
    return { store: sqliteStore(file, zone), origin, local: true };
  }
  // No shared-store configuration means no public or organizer operations.
  if (!dsnFile || !hashFile) return;
  // A local preview never attaches a provider. Allow only pre-existing
  // operator-managed files in shared mode. Do not request or refresh a grant.
  const external = idsFile !== undefined || tokenFile !== undefined;
  if (external && (!idsFile || !tokenFile || !isAbsolute(idsFile) || !isAbsolute(tokenFile)))
    return;
  const copying = copyId !== undefined || copyToken !== undefined;
  if (
    copying &&
    (!copyId ||
      !copyToken ||
      !isAbsolute(copyId) ||
      !isAbsolute(copyToken) ||
      copyToken === tokenFile ||
      copyId === idsFile)
  )
    return;
  const selected = external
    ? (await readFile(idsFile!, "utf8"))
        .split(/\r?\n/)
        .map((id) => id.trim())
        .filter(Boolean)
    : [];
  const provider = external
    ? googleFreeBusy(selected, () => readFile(tokenFile!, "utf8"))
    : undefined;
  const copies = copying
    ? googleCopies(await readFile(copyId!, "utf8"), selected, () => readFile(copyToken!, "utf8"))
    : undefined;
  const organizerHash = readFileSync(hashFile, "utf8").trim();
  if (!/^[\da-f]{64}$/.test(organizerHash)) return;
  const db = postgres(readFileSync(dsnFile, "utf8").trim(), {
    max: 2,
    idle_timeout: 60,
    connect_timeout: 8,
    onnotice: () => {},
  });
  try {
    const store = await postgresStore(db, zone);
    return {
      store: provider ? checkedStore(store, provider) : store,
      ...(copies ? { copies } : {}),
      local: false,
      origin: "https://anveio.com",
      organizerHash,
    };
  } catch (err) {
    await db.end({ timeout: 1 });
    throw err;
  }
}
