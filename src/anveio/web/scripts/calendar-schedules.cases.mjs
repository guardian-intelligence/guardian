import { describe, it, expect } from "vitest";
export default function schedules({ post, ok, call, booking, event }) {
  describe("date-only schedules", () => {
    it("uses just the three overrides, including split hours and a skipped DST hour", async () => {
      const overrides = [
        { date: "2027-03-12", startTime: "09:00", endTime: "10:00" },
        { date: "2027-03-12", startTime: "15:00", endTime: "15:30" },
        { date: "2027-03-13", startTime: "11:00", endTime: "12:00" },
        { date: "2027-03-14", startTime: "01:00", endTime: "04:00" },
      ];
      const cal = await post("!schedules", {
        name: "Spring",
        timeZone: "America/Los_Angeles",
        availability: [],
        overrides,
      });
      const e = await post("!event-types", { ...event, windowDays: 180, scheduleId: cal.id });
      const query =
        "slots?eventTypeId=" +
        e.id +
        "&start=2027-03-01&end=2027-03-31&timeZone=America/Los_Angeles&format=range";
      const days = await ok(query);
      expect(Object.keys(days)).toEqual(["2027-03-12", "2027-03-13", "2027-03-14"]);
      expect(days["2027-03-12"]).toHaveLength(3);
      expect(days["2027-03-14"].map((r) => r.start)).toEqual([
        "2027-03-14T09:00:00.000Z",
        "2027-03-14T09:30:00.000Z",
        "2027-03-14T10:00:00.000Z",
        "2027-03-14T10:30:00.000Z",
      ]);
      expect((await call("bookings", "POST", booking(e.id, "2027-03-11T17:00:00Z"))).status).toBe(
        409,
      );
      await post("bookings", booking(e.id, days["2027-03-13"][0].start));
      const path = "!schedules/" + cal.id;
      expect(
        (
          await call(path, "PATCH", {
            overrides: [...overrides, { ...overrides[0], startTime: "09:15" }],
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await call(path, "PATCH", {
            overrides: [...overrides, { date: "2027-03-12", startTime: "00:00", endTime: "00:00" }],
          })
        ).status,
      ).toBe(422);
      const saved = await ok(
        path,
        "PATCH",
        { overrides: overrides.filter((r) => r.date !== "2027-03-13") },
        { "if-match": String(cal.version) },
      );
      expect(saved.version).toBe(2);
      expect(Object.keys(await ok(query))).toEqual(["2027-03-12", "2027-03-14"]);
      expect((await ok("!workspace")).bookings[0].status).toBe("accepted");
    });
    it("invalidates stale edits on both schedules when switching the default", async () => {
      const a = await ok("!schedules/default");
      const b = await post("!schedules", { name: "Replacement", timeZone: "UTC" });
      const ifMatch = { "if-match": "1" };
      const path = "!schedules/" + b.id;
      expect(a.version).toBe(1);
      const updated = await ok(path, "PATCH", { isDefault: true }, ifMatch);
      expect(updated.version).toBe(2);
      expect((await call(path, "PATCH", { name: "Lost change" }, ifMatch)).status).toBe(412);
      expect((await call("!schedules/" + a.id, "DELETE", {}, ifMatch)).status).toBe(412);
      expect((await ok("!schedules/" + a.id)).version).toBe(2);
      expect((await ok("!schedules/default")).id).toBe(b.id);
      expect((await ok(path)).name).toBe("Replacement");
    });
  });
}
