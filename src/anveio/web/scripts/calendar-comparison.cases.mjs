import { describe, it, expect } from "vitest";
import { localCheck, localFlag } from "../src/calendar/localComparison";
import { readSnapshot } from "../src/calendar/importCalendar";
export default function comparisonCases() {
  describe("In-browser calendar comparison", () => {
    const slot = (start, end) => ({
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    });
    const interval = slot("2026-03-08T10:00Z", "2026-03-08T10:30Z");
    const check = localCheck(
      { through: "2026-03-08", intervals: [interval], considered: 1, ignored: 0 },
      "America/Los_Angeles",
    );
    it("checks half-open bounds and marks any intersection even across the daylight jump", () => {
      expect(localFlag(undefined, interval)).toBeUndefined();
      expect(localFlag(check, slot("2026-03-08T09:30Z", interval.start))).toBeUndefined();
      expect(localFlag(check, slot(interval.end, "2026-03-08T11:00Z"))).toBeUndefined();
      expect(localFlag(check, slot("2026-03-08T09:59:59Z", "2026-03-08T10:00:01Z"))).toBe("busy");
      expect(localFlag(check, interval)).toBe("busy");
    });
    it("marks incomplete checks at the end of the export's local day", () => {
      expect(check.end).toBe("2026-03-09T07:00:00.000Z");
      expect(localFlag(check, slot("2026-03-09T06:59Z", check.end))).toBeUndefined();
      expect(localFlag(check, slot("2026-03-09T06:59Z", "2026-03-09T07:01Z"))).toBe("limited");
      expect(localFlag(check, slot(interval.start, "2026-03-10T06:00Z"))).toBe("busy");
    });
    it("discards event details and interprets a floating hour using the guest's choice", () => {
      const text = [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "SUMMARY:Private marker",
        "UID:private-123",
        "DTSTART:20260308T030000",
        "DTEND:20260308T033000",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
      const read = (zone) =>
        localCheck(readSnapshot(text, zone, Date.parse("2026-03-01T12:00Z")), zone);
      expect(read("America/Los_Angeles")).toEqual({
        intervals: [interval],
        through: null,
        end: null,
      });
      expect(localFlag(read("America/New_York"), interval)).toBeUndefined();
    });
  });
}
