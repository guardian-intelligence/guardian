import { describe, it, expect } from "vitest";
export default function setupCases({ ok, call, post, makeInvite, event, first, booking }) {
  const route = "!me/onboarding";
  const meta = "!workspace?view=setup";
  const current = async () => (await ok(meta)).setup;
  const details = { name: "Robin", timeZone: "America/Denver", scheduleTimeZone: "Asia/Tokyo" };
  const payload = (availability) => ({
    username: "robin",
    completedOnboarding: true,
    setup: { ...details, ...(availability ? { availability } : {}) },
  });
  const day = { days: ["Sunday"], startTime: "10:00", endTime: "12:00" };
  describe("one owner setup", () => {
    it("tracks a personal username and irreversible completion without any external account operations", async () => {
      expect((await call(route.slice(1))).status).toBe(401);
      expect((await call(route.slice(1), "PATCH", { completedOnboarding: true })).status).toBe(401);
      expect(await ok(route)).toEqual({ username: "anveio", completedOnboarding: false });
      for (const input of [
        {},
        { username: "user name" },
        { completedOnboarding: false },
        { access: "owner" },
        { username: "one", setup: details },
      ])
        expect((await call(route, "PATCH", input)).status).toBe(422);
      const e = await makeInvite();
      const page = await post("!event-types", { ...event, slug: "hello" });
      expect((await current()).hasLinks).toBe(true);
      expect(await ok(route, "PATCH", { username: "robin" })).toEqual({
        username: "robin",
        completedOnboarding: false,
      });
      expect((await call("public/anveio/hello")).status).toBe(404);
      expect((await ok("public/robin/hello")).id).toBe(page.id);
      expect((await ok("i/" + e.id)).id).toBe(e.id);
      const done = await ok(route, "PATCH", { completedOnboarding: true });
      expect(done).toEqual({ username: "robin", completedOnboarding: true });
      expect(await ok(route, "PATCH", { completedOnboarding: true })).toEqual(done);
      expect((await call(route, "PATCH", { completedOnboarding: false })).status).toBe(422);
      expect((await ok("!workspace?view=composer")).setupComplete).toBe(true);
    });
    it("changes hours and profile together, keeps overrides, prevents stale tabs and preserves existing bookings", async () => {
      const inv = await makeInvite();
      const b = await post("bookings", booking(inv.id));
      const initial = await current();
      expect((await call(route, "PATCH", payload([day]))).status).toBe(412);
      const overrides = [{ date: "2027-01-12", startTime: "00:00", endTime: "00:00" }];
      const prior = await ok("!schedules/default", "PATCH", { overrides });
      expect(
        (await call(route, "PATCH", payload([day]), { "If-Match": initial.version })).status,
      ).toBe(412);
      const view = await current();
      expect(view.schedule.overrides).toBe(1);
      const headers = { "If-Match": view.version };
      expect((await call(route, "PATCH", payload([day, day]), headers)).status).toBe(422);
      expect((await current()).version).toBe(view.version);
      expect(await ok("!schedules/default")).toEqual(prior);
      await ok(route, "PATCH", payload([day]), headers);
      expect(await ok("!schedules/default")).toMatchObject({
        id: prior.id,
        version: prior.version + 1,
        timeZone: details.scheduleTimeZone,
        availability: [day],
        overrides,
      });
      expect(await current()).toMatchObject({
        name: details.name,
        timeZone: details.timeZone,
        username: "robin",
        completedOnboarding: true,
      });
      expect((await ok("!bookings/" + b.uid)).start).toBe(first);
      expect((await call(route, "PATCH", payload([]), headers)).status).toBe(412);
    });
    it("keeps private defaults, meeting and client details out of setup and status requests", async () => {
      await ok("!me/invite-defaults", "PUT", { location: "Default restricted room" });
      await makeInvite({ description: "Sensitive meeting" });
      await post("!busy", { title: "Personal time", start: first, end: "2027-01-04T17:00:00Z" });
      for (const p of [meta, "!workspace?view=summary", route]) {
        const data = JSON.stringify(await ok(p));
        expect(data).not.toMatch(/Default restricted room|Sensitive meeting|Personal time|options/);
      }
    });
  });
}
