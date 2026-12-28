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
