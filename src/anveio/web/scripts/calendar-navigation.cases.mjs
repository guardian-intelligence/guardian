import { describe, expect, it } from "vitest";
import { dayLabel, rangeLabel } from "../src/calendar/time";
import { adjacentDate } from "../src/calendar/calendarNavigation";
export default function navigationCases() {
  describe("meeting dates with explicit years", () => {
    const start = "2026-12-31T23:45:00.000Z",
      end = "2027-01-01T00:15:00.000Z";
    it("makes each side of midnight explicit and keeps both years in compact labels", () => {
      for (const style of ["compact", "full"]) {
        expect(rangeLabel(start, end, "UTC", false, style)).toMatch(
          /31, 2026.*11:45pm.*1, 2027.*12:15am/,
        );
        expect(rangeLabel(start, end, "America/Los_Angeles", true, style)).toMatch(
          /31, 2026.*15:45.*16:15/,
        );
        expect(rangeLabel(start, end, "Asia/Tokyo", true, style)).toMatch(/1, 2027.*08:45.*09:15/);
      }
      expect(dayLabel("2028-07-13", "compact")).toMatch(/Jul 13, 2028/);
      expect(rangeLabel(start, end, "UTC")).toContain("January 1, 2027");
    });
    it("explains local clock changes without confusing elapsed time or imported seconds", () => {
      expect(
        rangeLabel("2027-11-07T05:45:00Z", "2027-11-07T06:10:00Z", "America/New_York", true),
      ).toMatch(/01:45 EDT.*01:10 EST.*Clocks move back 1 hour/);
      expect(
        rangeLabel("2027-03-14T06:55:00Z", "2027-03-14T07:10:00Z", "America/New_York"),
      ).toMatch(/1:55am EST.*3:10am EDT.*Clocks move forward 1 hour/);
      expect(
        rangeLabel("2027-04-03T14:45:00Z", "2027-04-03T15:10:00Z", "Australia/Lord_Howe"),
      ).toContain("Clocks move back 30 minutes");
      expect(
        rangeLabel("2027-11-07T05:45:57Z", "2027-11-07T06:10:04Z", "Asia/Kathmandu"),
      ).not.toContain("Clocks move");
      expect(
        rangeLabel(
          "2027-11-07T05:45:00Z",
          "2027-11-07T06:10:00Z",
          "America/New_York",
          true,
          "compact",
        ),
      ).not.toContain("Clocks move");
    });
    it("distinguishes each side of a repeated hour", () => {
      expect(
        rangeLabel("2027-11-07T08:30:00Z", "2027-11-07T09:30:00Z", "America/Los_Angeles"),
      ).toMatch(/2027.*1:30am PDT.*1:30am PST/);
    });
  });
  describe("date grid keyboard movement", () => {
    const go = (
      d,
      key,
      { week = 0, min = "2026-01-01", max = "2030-12-31", skip = [], shift = false } = {},
    ) => adjacentDate(d, key, shift, week, min, max, (x) => !skip.includes(x));
    it("walks a seven-day row and honors the configured week start", () => {
      expect(go("2027-01-01", "Home")).toBe("2026-12-27");
      expect(go("2027-01-01", "Home", { week: 1 })).toBe("2026-12-28");
      expect(go("2027-01-01", "End", { week: 1 })).toBe("2027-01-03");
      expect(go("2027-01-01", "End", { week: 1, skip: ["2027-01-03", "2027-01-02"] })).toBe(
        "2027-01-01",
      );
      expect(go("2027-01-01", "Home", { min: "2026-12-31" })).toBe("2026-12-31");
    });
    it("skips unavailable dates, retains the weekday on vertical movement and respects boundaries", () => {
      const skip = ["2027-01-02", "2027-01-03", "2027-01-08"];
      expect(go("2027-01-01", "ArrowRight", { skip })).toBe("2027-01-04");
      expect(go("2027-01-04", "ArrowLeft", { skip })).toBe("2027-01-01");
      expect(go("2027-01-01", "ArrowDown", { skip })).toBe("2027-01-15");
      expect(go("2027-01-15", "ArrowUp", { skip })).toBe("2027-01-01");
      expect(go("2027-01-15", "ArrowDown", { max: "2027-01-21" })).toBe("");
      expect(go("2027-01-01", "ArrowLeft", { min: "2027-01-01" })).toBe("");
      expect(go("2027-01-01", "Enter")).toBeUndefined();
    });
    it("clamps leap days and shifts to the nearest available appointment", () => {
      expect(go("2028-01-31", "PageDown")).toBe("2028-02-29");
      expect(go("2028-02-29", "PageDown", { shift: true })).toBe("2029-02-28");
      expect(go("2028-02-29", "PageUp", { shift: true })).toBe("2027-02-28");
      expect(go("2028-02-29", "PageUp", { skip: ["2028-01-29"] })).toBe("2028-01-28");
      expect(go("2028-02-29", "PageDown", { skip: ["2028-03-29"] })).toBe("2028-03-30");
      expect(go("2027-01-31", "PageDown", { skip: ["2027-02-28"] })).toBe("2027-02-27");
      expect(go("2028-02-29", "PageDown", { max: "2028-02-29" })).toBe("");
    });
  });
}
