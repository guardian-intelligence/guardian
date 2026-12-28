import { createHash, randomBytes } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import * as v from "valibot";
import { googleFreeBusy } from "./freeBusy.server";
import { providerJson } from "./providerJson.server";
import { apiBase, type Booking } from "./model";
import type { Store } from "./store.server";
import { fail } from "./errors";

const nonempty = v.pipe(v.string(), v.minLength(1), v.maxLength(8192));
const config = v.strictObject({
  client: nonempty,
  secret: nonempty,
  subject: nonempty,
  email: v.pipe(v.string(), v.email()),
  refresh: nonempty,
});
const tokenResult = v.object({ access_token: nonempty, expires_in: v.number() });
const identity = v.object({ sub: nonempty, email: nonempty, email_verified: v.literal(true) });
const events = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const callback = "https://anveio.com" + apiBase + "/google/callback";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const denied = (): never =>
  fail(403, "google_signin", "Sign in with the organizer’s Google account.");
const options = { redirect: "error", credentials: "omit", cache: "no-store" } as const;
const prefix = "__Secure-anveio-oauth=";
export type PersonalGoogle = ReturnType<typeof personalGoogle>;

export function personalGoogle(input: unknown, send: typeof fetch = fetch) {
  const g = v.parse(config, input);
  let cached: Promise<{ value: string; until: number }> | undefined;
  async function exchange(fields: Record<string, string>) {
    const response = await send("https://oauth2.googleapis.com/token", {
      ...options,
      method: "POST",
      signal: AbortSignal.timeout(6000),
      body: new URLSearchParams({ client_id: g.client, client_secret: g.secret, ...fields }),
    });
    return v.parse(tokenResult, await providerJson(response, 32768));
  }
  async function access(): Promise<string> {
    if (cached) {
      const t = await cached;
      if (t.until > Date.now()) return t.value;
    }
    cached = exchange({ grant_type: "refresh_token", refresh_token: g.refresh })
      .then((t) => ({
        value: t.access_token,
        until: Date.now() + Math.max(0, t.expires_in - 120) * 1000,
      }))
      .catch((err: unknown) => {
        cached = undefined;
        throw err;
      });
    return (await cached).value;
  }
  const flows = new Map<string, { binding: string; verifier: string; until: number }>();
  function start(headers: HeadersInit) {
    const state = random(),
      binding = random(),
      verifier = random();
    for (const [key, f] of flows) if (f.until <= Date.now() || flows.size >= 128) flows.delete(key);
    flows.set(state, { binding, verifier, until: Date.now() + 600000 });
    const query = new URLSearchParams({
      state,
      client_id: g.client,
      redirect_uri: callback,
      response_type: "code",
      scope: "openid email",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      prompt: "select_account",
    });
    const h = new Headers(headers);
    h.set("location", "https://accounts.google.com/o/oauth2/v2/auth?" + query);
    h.set(
      "set-cookie",
      prefix +
        binding +
        "; Max-Age=600; Secure; HttpOnly; SameSite=Lax; Path=" +
        apiBase +
        "/google",
    );
    return new Response(null, { status: 303, headers: h });
  }
  async function authorize(request: Request) {
    const q = new URL(request.url).searchParams,
      state = q.get("state") ?? "",
      code = q.get("code");
    const f = flows.get(state);
    if (
      !f ||
      !code ||
      code.length > 4096 ||
      f.until <= Date.now() ||
      q.getAll("state").length !== 1 ||
      q.getAll("code").length !== 1 ||
      !request.headers
        .get("cookie")
        ?.split(";")
        .some((s) => s.trim() === prefix + f.binding)
    )
      return denied();
    flows.delete(state);
    const t = await exchange({
      grant_type: "authorization_code",
      code,
      redirect_uri: callback,
      code_verifier: f.verifier,
    });
    const me = v.parse(
      identity,
      await providerJson(
        await send("https://openidconnect.googleapis.com/v1/userinfo", {
          ...options,
          signal: AbortSignal.timeout(6000),
          headers: { authorization: "Bearer " + t.access_token },
        }),
        16384,
      ),
    );
    if (me.sub !== g.subject || me.email.toLowerCase() !== g.email.toLowerCase()) denied();
  }
  async function api(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ) {
    const response = await send(url, {
      ...options,
      ...init,
      signal: AbortSignal.timeout(8000),
      headers: {
        ...init.headers,
        "content-type": "application/json",
        authorization: "Bearer " + (await access()),
      },
    });
    if (response.status === 401) cached = undefined;
    return response;
  }
  // Never send guest addresses, receipt links, form answers or attendee invitations.
  async function mirror(b: Booking, remove: boolean) {
    const id = digest("anveio-calendar:" + b.uid);
    const url = events + "/" + id;
    const previous = await api(
      url +
        "?fields=id,etag,status,attendees,attendeesOmitted,recurrence,extendedProperties,organizer",
    );
    const missing = previous.status === 404 || previous.status === 410;
    let etag = "";
    if (missing) {
      await previous.body?.cancel();
      if (remove) return;
    } else {
      const event = v.parse(
        v.object({
          id: nonempty,
          etag: nonempty,
          status: nonempty,
          attendeesOmitted: v.optional(v.literal(false)),
          attendees: v.optional(v.array(v.unknown())),
          recurrence: v.optional(v.unknown()),
          organizer: v.optional(v.object({ self: v.optional(v.boolean()) })),
          extendedProperties: v.optional(
            v.object({ private: v.optional(v.record(v.string(), v.string())) }),
          ),
        }),
        await providerJson(previous, 65536),
      );
      if (remove && event.status === "cancelled") return;
      if (
        event.id !== id ||
        event.status === "cancelled" ||
        event.extendedProperties?.private?.anveio !== id ||
        !event.organizer?.self ||
        event.attendees?.length ||
        event.recurrence
      )
        throw Error("External calendar copy changed");
      etag = event.etag;
    }
    const body = {
      summary: b.title,
      location: b.location || "",
      start: { dateTime: b.start },
      end: { dateTime: b.end },
      visibility: "private",
      extendedProperties: { private: { anveio: id } },
    };
    const result = await api((missing ? events : url) + "?sendUpdates=none", {
      method: remove ? "DELETE" : missing ? "POST" : "PATCH",
      headers: etag ? { "if-match": etag } : {},
      ...(remove ? {} : { body: JSON.stringify(missing ? { ...body, id } : body) }),
    });
    if (remove && result.status === 204) return;
    const saved = v.parse(
      v.object({ id: nonempty, status: nonempty }),
      await providerJson(result, 65536),
    );
    if (saved.id !== id || saved.status !== "confirmed" || remove)
      throw Error("Google save not confirmed");
  }
  let healthy = true;
  return {
    start,
    authorize,
    mirror,
    read: googleFreeBusy([g.email], access, send),
    status: () => healthy,
    report: (ok: boolean) => {
      healthy = ok;
    },
  };
}

// Booking rows serve as the durable queue. Journal intent before a provider
// write so a lost reply followed by cancellation is reconciled after restart.
export function reconciler(store: Store, google: PersonalGoogle, file: string) {
  let journal: Map<string, string> | undefined;
  let active = false;
  async function save() {
    await writeFile(file + ".next", JSON.stringify([...journal!]), { mode: 0o600 });
    await rename(file + ".next", file);
  }
  return async function sync() {
    if (active) return;
    active = true;
    try {
      if (!journal) {
        const raw = await readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
          if (e.code === "ENOENT") return "[]";
          throw e;
        });
        journal = new Map(v.parse(v.array(v.tuple([nonempty, nonempty])), JSON.parse(raw)));
      }
      const rows = await store.run("snapshot", (s) =>
        s.bookings.filter((b) => Date.parse(b.end) > Date.now() || journal!.has(b.uid)),
      );
      let healthy = true;
      for (const b of rows) {
        const old = journal.get(b.uid);
        const remove = b.status !== "accepted";
        if (!old && remove) continue;
        const version = digest(JSON.stringify([b.title, b.location, b.start, b.end]));
        if (!remove && old === version) continue;
        if (!old) {
          journal.set(b.uid, "pending");
          await save();
        }
        try {
          await google.mirror(b, remove);
        } catch {
          healthy = false;
          continue;
        }
        if (remove) journal.delete(b.uid);
        else journal.set(b.uid, version);
        await save();
      }
      google.report(healthy);
    } catch {
      journal = undefined;
      google.report(false);
    } finally {
      active = false;
    }
  };
}
