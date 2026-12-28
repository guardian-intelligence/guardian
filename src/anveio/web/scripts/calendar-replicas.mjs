// Exercise the built Nitro server with two processes, a private temporary
// Unix-socket database and only synthetic bookings. No provider settings,
// working organizer credential, inherited database URL or external requests.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { join, dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import postgres from "postgres";

// Pass a secure URL directly to the built app's Fetch handler to
// isolate its HTTPS contract from proxy and TLS termination. This
// process calls no remote HTTP server and never signs in.
if (process.argv[2] === "--secure-url") {
  await import(pathToFileURL(process.argv[3]).href);
  const app = globalThis.__nitro__.default;
  const session = await app.fetch(
    new Request("https://anveio.com/calendar/api/v2/session", {
      headers: { "x-anveio-workspace": "owner", origin: "https://anveio.com" },
    }),
  );
  assert.equal(session.status, 200);
  assert.equal(session.headers.get("set-cookie"), null);
  assert.deepEqual((await session.json()).data, { authenticated: false });
  process.exit(0);
}

const initdb = process.env.CALENDAR_TEST_INITDB;
assert.ok(initdb && existsSync(initdb), "Set CALENDAR_TEST_INITDB to a local test initdb");
const root = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL("../.output", import.meta.url));
const entry = join(root, "server/index.mjs");
assert.ok(existsSync(entry), "Build the Anveio web app first");
const dir = mkdtempSync("/tmp/anveio-replicas-");
const recovery = process.env.CALENDAR_TEST_RESTORE === "1";
let pg = join(dir, "pg");
const host = "127.0.0.1";
// Use only this fixture's private socket. Command-line tools must not inherit
// shell PG* settings, a default password file, or a remote service name.
const pgTool = (name, ...args) =>
  execFileSync(join(dirname(initdb), name), args, {
    cwd: dir,
    timeout: 45000,
    env: { HOME: dir, PATH: dirname(initdb) + ":/usr/bin:/bin", LC_ALL: "C" },
  });
const controller = (...args) => pgTool("pg_ctl", "-D", pg, ...args);
const sqlite = join(dir, "test.sqlite");
const dsn = join(dir, "fixture-db"),
  disabled = join(dir, "disabled");
const active = new Set();
let started = false,
  db;

async function stop(server) {
  const { child } = server;
  if (child.exitCode === null && child.signalCode === null) {
    const done = once(child, "exit");
    child.kill("SIGTERM");
    const guard = setTimeout(() => child.kill("SIGKILL"), 7000);
    try {
      await done;
    } finally {
      clearTimeout(guard);
    }
  }
  active.delete(server);
}
async function launch(local = false) {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const port = String(socket.address().port);
  const origin = "http://" + host + ":" + port;
  const settings = local
    ? {
        ANVEIO_CALENDAR_LOCAL_DB: sqlite,
        ANVEIO_CALENDAR_LOCAL_ORIGIN: origin,
      }
    : {
        ANVEIO_CALENDAR_DATABASE_URL_FILE: dsn,
        ANVEIO_CALENDAR_OWNER_SHA256_FILE: disabled,
      };
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(process.execPath, [entry], {
    cwd: dir,
    env: {
      NODE_ENV: "production",
      NITRO_HOST: host,
      HOST: host,
      PORT: port,
      NITRO_PORT: port,
      ANVEIO_CALENDAR_ZONE: "UTC",
      ...settings,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const server = { child, port, origin, local };
  active.add(server);
  for (let i = 0; i < 180; i++) {
    assert.equal(child.exitCode, null);
    try {
      const res = await fetch(origin + "/healthz", {
        redirect: "error",
        signal: AbortSignal.timeout(500),
      });
      await res.text();
      if (res.status === 200) return server;
    } catch {
      /* still starting */
    }
    await wait(50);
  }
  assert.fail("App did not start");
}

// Send all traffic to loopback, including requests with a synthetic
// proxy's Host and X-Forwarded-Proto. Never follow redirects.
function call(server, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        port: server.port,
        agent: false,
        path: "/calendar/api/v2/" + path,
        method,
        signal: AbortSignal.timeout(12000),
        headers: {
          ...(server.local
            ? { "x-anveio-workspace": "local", origin: server.origin }
            : {
                host: "anveio.com",
                "x-forwarded-proto": "https",
                "x-forwarded-host": "anveio.com",
                origin: "https://anveio.com",
                "sec-fetch-site": "same-origin",
              }),
          "content-type": "application/json",
          ...headers,
        },
      },
      async (res) => {
        try {
          const bytes = [];
          for await (const part of res) bytes.push(part);
          const payload = JSON.parse(Buffer.concat(bytes));
          assert.match(res.headers["cache-control"], /no-store/);
          resolve({ ...payload, status: res.statusCode });
        } catch (e) {
          reject(e);
        }
      },
    );
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

function startDatabase(fresh) {
  if (fresh)
    pgTool("initdb", "-D", pg, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C");
  controller(
    "-o",
    "-p 5432 -k " + dir + " -c listen_addresses=",
    "-l",
    join(dir, "log"),
    "-w",
    "start",
  );
  started = true;
  db = postgres({
    host: dir,
    port: 5432,
    database: "postgres",
    username: "postgres",
    onnotice: () => {},
  });
}

async function haltDatabase() {
  await db.end();
  db = null;
  controller("-m", "fast", "-w", "stop");
  started = false;
}

try {
  startDatabase(true);
  writeFileSync(dsn, "postgresql://postgres@localhost/postgres?host=" + encodeURIComponent(dir), {
    mode: 0o600,
  });
  // Satisfies the configuration shape without giving the test a bearer.
  writeFileSync(disabled, "0".repeat(64), { mode: 0o600 });
  const [a, b] = await Promise.all([launch(), launch()]);
  const replicas = [a, b];
  const identity = await Promise.all(
    replicas.map((app) => call(app, "session", { headers: { "x-anveio-workspace": "owner" } })),
  );
  for (const r of identity) {
    assert.equal(r.status, 403);
    assert.equal(r.error.code, "origin");
  }
  for (const app of replicas) {
    assert.equal(
      (await call(app, "workspace", { headers: { "x-anveio-workspace": "local" } })).status,
      401,
    );
  }
  const client = await launch(true);
  const date = new Date(Date.now() + 38 * 86400000);
  date.setUTCHours(19, 0, 0, 0);
  const options = [0, 75, 150].map((n) => new Date(+date + 60000 * n).toISOString());
  const fixture = await call(client, "invites", {
    method: "POST",
    body: {
      title: "Shared calendar",
      lengthInMinutes: 30,
      options,
      timeZone: "UTC",
      holdOptions: true,
    },
  });
  assert.equal(fixture.status, 201);
  const id = fixture.data.id;
  await stop(client);
  // Reuse the released local port for the isolated HTTPS URL check.
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--secure-url", entry], {
    cwd: dir,
    timeout: 15000,
    env: {
      NODE_ENV: "production",
      HOST: host,
      NITRO_HOST: host,
      NITRO_PORT: client.port,
      PORT: client.port,
      ANVEIO_CALENDAR_DATABASE_URL_FILE: dsn,
      ANVEIO_CALENDAR_OWNER_SHA256_FILE: disabled,
    },
  });
  console.log(
    "Verified secure URL handling, no header-only HTTPS and no preview access in shared mode.",
  );
  // Transfer only rows from the temporary local fixture created above.
  // Never import an existing data directory or need a working owner secret.
  const input = new DatabaseSync(sqlite, { readOnly: true });
  try {
    const rows = input.prepare("select kind,id,body from anveio_calendar_v1").all();
    assert.ok(rows.some((r) => r.id === id));
    await db.begin(async (tx) => {
      await tx`delete from anveio_calendar_v1`;
      await tx`insert into anveio_calendar_v1 ${tx(rows, "kind", "id", "body")}`;
    });
  } finally {
    input.close();
  }
  const link = "i/" + id;
  for (const replica of replicas) assert.equal((await call(replica, link)).status, 200);
  const choices = await Promise.all(
    options.map(async (start, i) => {
      const replica = replicas[i % 2];
      const hold = await call(replica, "slots/reservations", {
        method: "POST",
        body: { eventTypeId: id, slotStart: start },
      });
      assert.equal(hold.status, 201);
      const reservationUid = hold.data.uid;
      assert.equal(
        (await call(replicas[1 - (i % 2)], "slots/reservations/" + reservationUid)).data.start,
        start,
      );
      return {
        method: "POST",
        headers: { "idempotency-key": crypto.randomUUID(), "x-anveio-reservation": reservationUid },
        body: {
          eventTypeId: id,
          reservationUid,
          start,
          attendee: {
            name: "Visitor " + i,
            email: "guest" + i + "@example.test",
            timeZone: "Europe/London",
          },
        },
      };
    }),
  );
  const attempts = await Promise.all(
    choices.map((claim, i) => call(replicas[1 - (i % 2)], "bookings", claim)),
  );
  assert.deepEqual(
    attempts.map((x) => x.status).sort((left, right) => left - right),
    [201, 410, 410],
  );
  const winner = attempts.findIndex((r) => r.status === 201);
  const booked = attempts[winner].data;
  assert.equal(booked.status, "accepted");
  assert.equal(booked.start, options[winner]);
  assert.ok(booked.receiptId && booked.receiptId !== booked.uid);
  for (const [i, result] of attempts.entries()) {
    if (i === winner) continue;
    assert.doesNotMatch(JSON.stringify(result), /example\.test|receiptId|attendee/);
    assert.equal((await call(a, link + "/receipt", { headers: choices[i].headers })).status, 404);
  }
  async function verify(app) {
    assert.equal((await call(app, link)).status, 410);
    const saved = await call(app, link + "/receipt", { headers: choices[winner].headers });
    assert.deepEqual(saved.data, { receiptId: booked.receiptId, status: "accepted" });
    const current = await call(app, "guest", { headers: { "x-anveio-booking": booked.receiptId } });
    assert.equal(current.data.uid, booked.uid);
    assert.equal(current.data.start, booked.start);
    const repeated = await call(app, "bookings", choices[winner]);
    assert.equal(repeated.data.receiptId, booked.receiptId);
  }
  for (const app of replicas) await verify(app);
  console.log(
    "Two HTTP replicas accepted exactly one of three concurrent held options and shared that receipt.",
  );
  await haltDatabase();
  // Both processes have a warm snapshot. An offline database must not
  // serve a cached private booking or accept another confirmation.
  const offline = await Promise.all([
    call(a, "guest", { headers: { "x-anveio-booking": booked.receiptId } }),
    call(b, "bookings", choices[winner]),
  ]);
  for (const result of offline) {
    assert.equal(result.status, 503);
    assert.equal(result.error.code, "unavailable");
    assert.equal(result.data, undefined);
  }
  console.log("Expected two unavailable responses while PostgreSQL was stopped.");
  startDatabase(false);
  await Promise.all(replicas.map(verify));
  console.log("Both warm processes recovered after PostgreSQL returned.");
  await Promise.all(replicas.map(stop));
  const cold = await Promise.all([launch(), launch()]);
  await Promise.all(cold.map(verify));
  const [row] =
    await db`select count(*)::integer as bookings from anveio_calendar_v1 where kind='bookings'`;
  assert.equal(row.bookings, 1);
  console.log(
    "Both restarted replicas recovered the private receipt. Retried claims left one booking after PostgreSQL restart.",
  );
  if (recovery) {
    const archive = join(dir, "snapshot.dump");
    const target = [
      "-h",
      dir,
      "-p",
      "5432",
      "-U",
      "postgres",
      "--no-password",
      "--dbname=postgres",
    ];
    // Include a binary sentinel in the media table, separate from resource
    // JSON. The test never reads a real profile or calendar.
    const marker = Buffer.from([0, 1, 255, 127, 128, 0]);
    await db`insert into anveio_calendar_media_v1 (id,body) values ('test-media',${marker})`;
    const snapshot = async () => ({
      rows: Array.from(await db`select kind,id,body from anveio_calendar_v1 order by kind,id`),
      media: Array.from(
        await db`select id,encode(body,'hex') as bytes from anveio_calendar_media_v1 order by id`,
      ),
    });
    const original = await snapshot();
    assert.deepEqual(original.media, [{ id: "test-media", bytes: marker.toString("hex") }]);
    pgTool("pg_dump", ...target, "--format=custom", "--file", archive);
    await Promise.all(cold.map(stop));
    await haltDatabase();

    // The first cluster remains offline. Nothing can fall back to its data.
    pg = join(dir, "recovered");
    startDatabase(true);
    const [empty] = await db`select to_regclass('anveio_calendar_v1') as rel`;
    assert.equal(empty.rel, null);
    pgTool("pg_restore", ...target, "--single-transaction", "--no-owner", "--no-acl", archive);
    assert.deepEqual(await snapshot(), original);
    // Exercise the restored trigger before application initialization can
    // reinstall it. Keep the fixture's real booking unchanged.
    await db.begin(async (tx) => {
      const [before] = await tx`select stamp from anveio_calendar_revision_v1 where singleton`;
      await tx`update anveio_calendar_v1 set body = body where kind = 'bookings'`;
      const [after] = await tx`select stamp from anveio_calendar_revision_v1 where singleton`;
      assert.equal(BigInt(after.stamp), BigInt(before.stamp) + 1n);
    });
    const recovered = await Promise.all([launch(), launch()]);
    await Promise.all(recovered.map(verify));
    const final = await snapshot();
    assert.equal(final.rows.filter((r) => r.kind === "bookings").length, 1);
    assert.deepEqual(final.media, original.media);
    console.log(
      "Restored PostgreSQL into an empty cluster. All resource rows, binary data and revision trigger verified. Both replicas recovered the same receipt, one booking and a closed invite.",
    );
  }
} finally {
  await Promise.all([...active].map(stop));
  if (db) await db.end({ timeout: 2 });
  if (started) controller("-m", "fast", "-w", "stop");
  rmSync(dir, { recursive: true, force: true });
}
