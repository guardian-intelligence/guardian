import { describe, it, expect } from "vitest";
export default function ownerClockCases({ post, ok, call, event }) {
  describe("personal calendar settings", () => {
    it("switches the default atomically, invalidates both schedule versions and preserves explicit schedule choices", async () => {
      const original = await ok("!schedules/default");
      const other = await post("!schedules", {
        name: "Night",
        timeZone: "Asia/Tokyo",
        availability: [{ days: ["Monday"], startTime: "20:00", endTime: "23:00" }],
      });
      const general = await post("!event-types", event);
      const pinned = await post("!event-types", {
        ...event,
        title: "Pinned",
        scheduleId: original.id,
      });
      expect(await ok("!me")).toMatchObject({ timeFormat: 12, defaultScheduleId: original.id });
      expect(
        await ok("!me", "PATCH", { timeFormat: 24, defaultScheduleId: other.id }),
      ).toMatchObject({ timeFormat: 24, defaultScheduleId: other.id });
      for (const e of [general, pinned]) {
        const data = await ok("public/anveio/" + e.slug);
        expect(data.timeZone).toBe(e === general ? "Asia/Tokyo" : "UTC");
        expect(data).not.toHaveProperty("timeFormat");
        expect(data).not.toHaveProperty("defaultScheduleId");
        const times = await ok(
          "slots?start=2027-01-04&end=2027-01-04&eventTypeId=" + e.id + "&format=range",
        );
        expect(times["2027-01-04"][0].start).toBe(
          e === general ? "2027-01-04T11:00:00.000Z" : "2027-01-04T09:00:00.000Z",
        );
      }
      const schedules = await ok("!schedules");
      expect(schedules.filter((s) => s.isDefault)).toEqual([
        { ...other, version: other.version + 1, isDefault: true },
      ]);
      for (const past of [original, other]) {
        expect(schedules.find((s) => s.id === past.id).version).toBe(past.version + 1);
        expect(
          (
            await call(
              "!schedules/" + past.id,
              "PATCH",
              { name: "Outdated" },
              { "If-Match": String(past.version) },
            )
          ).status,
        ).toBe(412);
      }
      await ok("!me", "PATCH", { defaultScheduleId: other.id });
      expect(await ok("!schedules")).toEqual(schedules);
      await ok("!schedules/" + original.id, "PATCH", { isDefault: true });
      expect((await ok("!me")).defaultScheduleId).toBe(original.id);
      expect((await ok("!schedules")).filter((x) => x.isDefault)).toHaveLength(1);
    });
    it("rejects invalid preferences and unknown schedules without changing the profile or public page", async () => {
      const before = await ok("!me");
      for (const timeFormat of ["12", false, null, 0, 13, 24.5])
        expect((await call("!me", "PATCH", { timeFormat })).status).toBe(422);
      for (const defaultScheduleId of [null, 1, "", "default"])
        expect((await call("!me", "PATCH", { defaultScheduleId })).status).toBe(422);
      const res = await call("!me", "PATCH", {
        name: "Do not save",
        timeFormat: 24,
        defaultScheduleId: crypto.randomUUID(),
      });
      expect(res.status).toBe(404);
      expect(await ok("!me")).toEqual(before);
      expect((await ok("public/anveio")).name).toBe(before.name);
    });
    it("keeps the clock on private summaries, separate from guest and one-off overrides", async () => {
      const start = await ok("!workspace/revision");
      await ok("!me", "PATCH", { timeFormat: 24 });
      for (const view of ["composer", "summary", "home", "setup"])
        expect((await ok("!workspace?view=" + view)).profile.timeFormat).toBe(24);
      expect(await ok("!workspace/revision")).not.toEqual(start);
      expect(await ok("!me/invite-defaults")).toMatchObject({ settings: null });
      expect(await ok("public/anveio")).not.toHaveProperty("timeFormat");
    });
  });
}
