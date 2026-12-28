import { createHash } from "node:crypto";
import { expect, it, describe } from "vitest";
import { handleCalendar } from "../src/calendar/api.server";

const origin = "https://calendar.example.test";
const base = origin + "/calendar/api/v2/";
const authorization = "Bearer " + "synthetic-test-input-".repeat(2);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const marker = { "x-anveio-workspace": "owner" };
const obtain = async (res) => {
  const value = res.headers.get("set-cookie");
  expect(value).toMatch(/^__Secure-anveio-calendar=[a-zA-Z0-9_-]{43};/);
  for (const flag of [
    "Secure",
    "SameSite=Strict",
    "HttpOnly",
    "Path=/calendar/api/v2",
    "Max-Age=28800",
  ])
    expect(value).toContain(flag);
  expect(value).not.toContain("Domain=");
  return value.split(";")[0];
};
export default function sessionCases({ current, advance, call, makeInvite, booking }) {
  const invoke = (path, method = "GET", headers = {}, body, overrides = {}) => {
    const env = {
      ...current(),
      local: false,
      origin,
      organizerHash: hash(authorization.slice(7)),
      ...overrides,
    };
    const request = new Request(base + path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return handleCalendar(request, env);
  };
  const signIn = (extra = {}) =>
    invoke("session", "POST", { origin, authorization, ...marker, ...extra });
  const check = async (cookie, extras = {}) =>
    (await invoke("session", "GET", { ...marker, cookie, ...extras })).json();
  describe("single owner browser session with synthetic authentication", () => {
    it("keeps login off the local preview and requires the configured owner over the application's origin", async () => {
      expect((await call("!session", "GET")).status).toBe(404);
      expect((await call("!session", "POST", {})).status).toBe(404);
      expect((await invoke("session", "GET", marker)).status).toBe(200);
      expect((await invoke("session", "POST", { ...marker, authorization })).status).toBe(403);
      expect((await invoke("session", "POST", { origin, authorization })).status).toBe(403);
      expect((await signIn({ origin: "https://different.example.test" })).status).toBe(403);
      expect((await signIn({ "sec-fetch-site": "cross-site" })).status).toBe(403);
      expect((await signIn({ authorization: "Bearer synthetic-invalid-input" })).status).toBe(401);
      expect((await signIn({ authorization: "" })).headers.has("set-cookie")).toBe(false);
      expect((await invoke("workspace", "GET", { "x-anveio-workspace": "local" })).status).toBe(
        401,
      );
      expect((await invoke("workspace", "GET", { authorization })).status).toBe(200);
      expect((await signIn()).headers.get("cache-control")).toContain("no-store");
    });
    it("rotates the browser session, never emits it in JSON, and revokes it on sign-out", async () => {
      const created = await signIn();
      const first = await obtain(created);
      const firstBody = await created.text();
      expect(firstBody).not.toContain(first.split("=")[1]);
      const second = await obtain(await signIn({ cookie: first }));
      expect(second).not.toBe(first);
      expect((await check(first)).data.authenticated).toBe(false);
      expect((await check(second)).data.authenticated).toBe(true);
      expect((await check(second + "; " + first)).data.authenticated).toBe(false);
      const headers = { cookie: second, ...marker };
      const workspace = await invoke("workspace", "GET", headers);
      expect(workspace.ok).toBe(true);
      expect(await workspace.text()).not.toMatch(/ownerSessions|idleUntil|organizerHash/);
      const stored = await current().store.run(false, (s) => s.ownerSessions);
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toContain(second.split("=")[1]);
      expect(
        (await invoke("workspace", "GET", { ...headers, authorization: "Bearer wrong" })).status,
      ).toBe(401);
      expect(
        (await invoke("workspace", "GET", headers, undefined, { organizerHash: hash("different") }))
          .status,
      ).toBe(401);
      expect((await invoke("session", "DELETE", headers)).status).toBe(403);
      const deleted = await invoke("session", "DELETE", { ...headers, origin });
      expect(deleted.headers.get("set-cookie")).toContain("Max-Age=0");
      expect((await invoke("workspace", "GET", headers)).status).toBe(401);
      expect((await check(second)).data.authenticated).toBe(false);
    });
    it("keeps public bookings guest-scoped in a signed-in browser and requires an explicit marker for private calls", async () => {
      const cookie = await obtain(await signIn());
      const e = await makeInvite();
      const res = await invoke("bookings", "POST", { origin, cookie }, booking(e.id));
      expect(res.status).toBe(201);
      const { data } = await res.json();
      expect(data).not.toHaveProperty("history");
      expect(data).not.toHaveProperty("hostIds");
      expect((await invoke("workspace", "GET", { cookie })).status).toBe(401);
      expect(
        (await invoke("workspace", "GET", { cookie, "x-anveio-workspace": "local" })).status,
      ).toBe(401);
      expect(
        (await invoke("bookings/" + data.uid + "/cancel", "POST", { cookie, ...marker }, {}))
          .status,
      ).toBe(403);
      expect(
        (
          await invoke(
            "bookings/" + data.uid + "/cancel",
            "POST",
            { origin, cookie, ...marker },
            {},
          )
        ).status,
      ).toBe(200);
    });
    it("bounds session count and expires inactive and continuously used sessions", async () => {
      const first = await obtain(await signIn());
      for (let n = 0; n < 5; n++) {
        advance(1);
        await signIn();
      }
      expect((await check(first)).data.authenticated).toBe(false);
      let cookie = await obtain(await signIn());
      advance(30);
      expect((await check(cookie)).data.authenticated).toBe(false);
      cookie = await obtain(await signIn());
      for (let i = 0; i < 19; i++) {
        advance(25);
        expect((await invoke("session", "PUT", { cookie, origin, ...marker })).status).toBe(200);
      }
      advance(5);
      expect((await invoke("session", "PUT", { cookie, origin, ...marker })).status).toBe(401);
      expect((await check(cookie)).data.authenticated).toBe(false);
    });
  });
}

export async function testSignOut(reader, writer) {
  const ask = (store, path, method = "GET", headers = {}) =>
    handleCalendar(
      new Request(base + path, { method, headers: { ...marker, origin, ...headers } }),
      {
        store,
        now: () => Date.parse("2027-01-01T00:00:00Z"),
        origin,
        local: false,
        organizerHash: hash(authorization.slice(7)),
      },
    );
  const cookie = await obtain(await ask(writer, "session", "POST", { authorization }));
  const path = "workspace?view=composer";
  expect((await ask(reader, path, "GET", { cookie })).status).toBe(200);
  expect((await ask(reader, path, "GET", {})).status).toBe(401);
  expect((await ask(writer, "session", "DELETE", { cookie })).status).toBe(200);
  expect((await ask(reader, path, "GET", { cookie })).status).toBe(401);
  expect((await (await ask(reader, "session", "GET", { cookie })).json()).data.authenticated).toBe(
    false,
  );
}

import { personalGoogle, reconciler } from "../src/calendar/personalGoogle.server";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const grant = {
  client: "fixture",
  secret: "fixture",
  subject: "one",
  email: "one@example.test",
  refresh: "offline",
};
const accessReply = () => Response.json({ access_token: "test", expires_in: 3600 });
it("binds Google login to this browser, one use, and the verified organizer only", async () => {
  let sub = "two";
  const google = personalGoogle(grant, async (url, init) => {
    if (url.endsWith("/token")) {
      expect(init.body.get("code_verifier")).toHaveLength(43);
      return accessReply();
    }
    return Response.json({ sub, email: grant.email, email_verified: true });
  });
  const s = { ownerSessions: [] };
  const env = {
    tenantRoot: true,
    google,
    organizerHash: hash("test"),
    origin: "https://anveio.com",
    store: { run: async (_, fn) => fn(s) },
  };
  const call = (path, headers = {}) =>
    handleCalendar(
      new Request(env.origin + "/calendar/api/v2/google/" + path, {
        headers: { host: "anveio.com", "x-forwarded-proto": "https", ...headers },
      }),
      env,
    );
  expect((await call("status")).status).toBe(401);
  for (const account of ["two", "one"]) {
    sub = account;
    const start = await call("start");
    const q = new URL(start.headers.get("location")).searchParams;
    expect(q.get("scope")).toBe("openid email");
    expect(q.get("code_challenge_method")).toBe("S256");
    const path = "callback?code=sample&state=" + q.get("state");
    const headers = {
      cookie: start.headers.get("set-cookie").split(";")[0],
      "sec-fetch-site": "cross-site",
    };
    expect((await call(path)).headers.get("location")).toContain("failed");
    const result = await call(path, headers);
    if (account === "two") expect(result.headers.get("location")).toContain("failed");
    else {
      await obtain(result);
      expect(result.headers.get("location")).toBe("/calendar");
    }
    expect((await call(path, headers)).headers.get("location")).toContain("failed");
  }
  expect(s.ownerSessions).toHaveLength(1);
});
it("reconciles a lost Google insert after restart, moves and cancels only private attendee-free copies", async () => {
  const dir = mkdtempSync(join(tmpdir(), "calendar-sync-"));
  try {
    let event;
    const writes = [];
    const google = personalGoogle(grant, async (url, init) => {
      if (url.endsWith("/token")) return accessReply();
      if (!init.method) return event ? Response.json(event) : new Response(null, { status: 404 });
      writes.push([init.method, url, init.headers["if-match"]]);
      if (init.method === "DELETE") return new Response(null, { status: 204 });
      event = {
        ...event,
        ...JSON.parse(init.body),
        status: "confirmed",
        etag: "version1",
        organizer: { self: true },
      };
      if (init.method === "POST") throw Error("lost reply");
      return Response.json(event);
    });
    const b = {
      uid: "one",
      title: "Meeting",
      attendee: { email: "private@example.test" },
      status: "pending",
      start: "2099-01-01T10:00:00Z",
      end: "2099-01-01T11:00:00Z",
    };
    const restart = () =>
      reconciler({ run: async (_, fn) => fn({ bookings: [b] }) }, google, join(dir, "journal"));
    const sync = restart();
    await sync();
    expect(writes).toHaveLength(0);
    b.status = "accepted";
    await sync();
    expect(google.status()).toBe(false);
    expect(event.id).toMatch(/^[0-9a-f]{64}$/);
    expect(event.visibility).toBe("private");
    expect(JSON.stringify(event)).not.toContain("example.test");
    const resumed = restart();
    await resumed();
    expect(google.status()).toBe(true);
    await restart()();
    expect(writes).toHaveLength(2);
    b.start = "2099-01-01T10:30:00Z";
    await resumed();
    expect(event.start.dateTime).toBe(b.start);
    b.status = "cancelled";
    event.attendees = [{}];
    await resumed();
    expect(google.status()).toBe(false);
    event.attendees = [];
    await resumed();
    await restart()();
    expect(writes.map((x) => x[0])).toEqual(["POST", "PATCH", "PATCH", "DELETE"]);
    for (const [method, url, etag] of writes) {
      expect(url).toContain("sendUpdates=none");
      if (method !== "POST") {
        expect(etag).toBe("version1");
        expect(url).toContain(event.id);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
