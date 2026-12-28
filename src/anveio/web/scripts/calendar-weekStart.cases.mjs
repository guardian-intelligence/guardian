import { describe, it, expect } from "vitest";
import { weekdays, dayAt, dayIndex, monthGrid } from "../src/calendar/time";
import { calendarPeriod } from "../src/calendar/bookingGrid";
import { interpret } from "../src/calendar/filterQuery";
import { periods } from "../src/calendar/availability";
export default function weekStartCases({ ok, post, call, event }) {
  describe("personal week boundaries", () => {
    it("uses the same first day for month, week, relative filters, keyboard cells and quotas", () => {
      for (const [i, weekStart] of weekdays.entries())
        for (const day of ["2026-12-31", "2027-01-01", "2028-02-29", "2028-03-01", "2029-12-30"]) {
          const days = calendarPeriod(day, "Week", weekStart);
          const first = days[0],
            last = days[6];
          expect(dayIndex(first)).toBe(i);
          expect(days).toContain(day);
          expect(periods(day, weekStart).week).toBe(first);
          expect(periods(dayAt(last, 1), weekStart).week).toBe(dayAt(first, 7));
          const month = calendarPeriod(day, "Month", weekStart);
          expect(month).toContain(day);
          expect(dayIndex(month[0])).toBe(i);
          const grid = monthGrid(day, day, weekStart);
          expect(dayIndex(dayAt(grid.dates[0], -grid.offset))).toBe(i);
          const filter = interpret("this week", Date.parse(day + "T12:00:00Z"), {
            weekStart,
            timeZone: "UTC",
          }).find((f) => f.id === "startTime");
          expect(filter.value).toEqual({ startDate: first, endDate: last });
        }
    });
    it("inherits the host preference until overridden, supports null reset and rejects unknown names", async () => {
      const e = await post("!event-types", event);
      const link = "!event-types/" + e.id;
      const publicPage = "public/anveio/" + e.slug;
      for (const day of weekdays) {
        await ok("!me", "PATCH", { weekStart: day });
        expect((await ok(publicPage)).weekStart).toBe(day);
      }
      await ok(link, "PATCH", { weekStart: "Wednesday" });
      expect((await ok(publicPage)).weekStart).toBe("Wednesday");
      expect((await ok("!me")).weekStart).toBe("Saturday");
      await ok(link, "PATCH", { weekStart: null });
      expect((await ok(publicPage)).weekStart).toBe("Saturday");
      for (const path of ["!me", link])
        expect((await call(path, "PATCH", { weekStart: "weekend" })).status).toBe(422);
    });
  });
}
