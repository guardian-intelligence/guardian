import { describe, expect, it } from "vitest";
import {
  calendarPeriod,
  calendarAxis,
  positions,
  byDay,
  keyboardTime,
  dragEligible,
  targetTime,
} from "../src/calendar/bookingGrid";
export default function gridCases() {
  const zone = "America/Los_Angeles";
  const date = "2027-11-07";
  const meeting = (uid, start, end) => ({
    uid,
    start: date + "T" + start + ":00Z",
    end: date + "T" + end + ":00Z",
  });
  describe("organizer calendar", () => {
    const event = { enabled: true, mode: "personal" };
    const b = { ...meeting("one", "08:30", "09:00"), lengthInMinutes: 30, status: "accepted" };
    it("maps a drop to a real occurrence, skipping nonexistent times and incomplete days", () => {
      const axis = calendarAxis([date, "2027-11-08", "2027-03-14"], zone);
      const at = (index, row, booking = b, e = event) =>
        targetTime(axis, { index, row }, 90, booking, e);
      expect(at(0, 146)).toMatchObject({ top: 150, start: date + "T09:30:00.000Z" });
      expect(at(0, 90)).toMatchObject({ top: 90, start: date + "T08:30:00.000Z" });
      expect(at(1, 146)).toBeUndefined();
      expect(at(1, 90)).toMatchObject({ top: 90, start: "2027-11-08T09:30:00.000Z" });
      expect(at(2, 210)).toBeUndefined();
      expect(at(1, -15)).toBeUndefined();
      expect(at(-1, 0)).toBeUndefined();
      expect(at(2, 1500)).toBeUndefined();
      const next = date + "T09:37:00.000Z";
      expect(at(0, 150, b, { ...event, options: [b.start, next] })).toMatchObject({
        top: 157,
        start: next,
      });
      expect(at(0, 150, { ...b, timeOptions: { starts: [b.start] } })).toBeUndefined();
      const skipped = calendarAxis(["2011-12-30"], "Pacific/Apia");
      expect(targetTime(skipped, { index: 0, row: 400 }, 90, b, event)).toBeUndefined();
      const x = calendarAxis(["2027-04-04"], "Australia/Lord_Howe");
      expect(targetTime(x, { index: 0, row: 120 }, 90, b, event).start).toEqual(
        "2027-04-03T15:00:00.000Z",
      );
    });
    it("only stages eligible meetings, has a keyboard alternative and keeps exact invitation choices", () => {
      expect(dragEligible(b, event, 0)).toBe(true);
      for (const invalid of [
        { status: "cancelled" },
        { seriesId: "one" },
        { sequenceBooking: {} },
        { seatUid: "x" },
        { discovery: {} },
        { timeOptions: { starts: [b.start] } },
      ])
        expect(dragEligible({ ...b, ...invalid }, event, 0)).toBe(false);
      expect(dragEligible(b, { ...event, enabled: false }, 0)).toBe(false);
      expect(dragEligible(b, event, Date.parse(b.start))).toBe(false);
      expect(keyboardTime(b, event, zone, "ArrowRight")).toEqual("2027-11-08T09:30:00.000Z");
      expect(keyboardTime(b, event, zone, "ArrowDown")).toEqual("2027-11-07T08:45:00.000Z");
      const next = "2027-11-08T10:09:00.000Z";
      const selection = { ...b, timeOptions: { starts: [b.start, next] } };
      expect(keyboardTime(selection, event, zone, "ArrowRight")).toBe(next);
      expect(keyboardTime(selection, event, zone, "ArrowLeft")).toBeUndefined();
      expect(
        keyboardTime({ ...b, start: "2027-03-13T10:15:00.000Z" }, event, zone, "ArrowRight"),
      ).toBeUndefined();
      const z = calendarAxis(["2027-01-01", "2027-01-02"], "UTC");
      expect(targetTime(z, { index: 1, row: 608 }, 605, b, event).start).toEqual(
        "2027-01-02T10:05:00.000Z",
      );
    });

    it("shows complete weeks and full months for both week starts without rolling away early dates", () => {
      const sunday = calendarPeriod("2027-01-01", "Week", "Sunday");
      expect(sunday[0]).toBe("2026-12-27");
      expect(sunday.at(-1)).toBe("2027-01-02");
      expect(calendarPeriod("2027-01-01", "Week", "Monday")[0]).toBe("2026-12-28");
      const leap = calendarPeriod("2028-02-27", "Month", "Sunday");
      expect(leap).toContain("2028-02-01");
      expect(leap).toContain("2028-02-29");
      expect(leap.at(-1)).toBe("2028-03-04");
      expect(calendarPeriod("2027-02-18", "Month", "Monday")).toHaveLength(28);
      expect(calendarPeriod("2027-05-31", "Month", "Sunday")).toHaveLength(42);
      expect(calendarPeriod(date, "Day", "Sunday")).toEqual([date]);
    });
    it("gives repeated times their own rows, aligns adjacent dates and handles non-hour changes", () => {
      const axis = calendarAxis([date, "2027-11-08"], zone);
      expect(axis.ticks).toHaveLength(1500);
      expect(axis.ticks[90]).toEqual({ minute: 90, repeat: false });
      expect(axis.ticks[150]).toEqual({ minute: 90, repeat: true });
      expect(axis.columns[1].gaps).toEqual([{ start: 120, end: 180 }]);
      const rows = positions(
        [meeting("early", "08:30", "09:00"), meeting("late", "09:30", "10:00")],
        axis.columns[0],
      );
      expect(rows.map((r) => [r.start, r.end, r.lane, r.width])).toEqual([
        [90, 120, 0, 1],
        [150, 180, 0, 1],
      ]);
      expect(calendarAxis(["2027-03-14"], zone).columns[0].gaps).toEqual([
        { start: 120, end: 180 },
      ]);
      expect(calendarAxis(["2027-04-04"], "Australia/Lord_Howe").ticks).toHaveLength(1470);
      expect(calendarAxis(["2027-10-03"], "Australia/Lord_Howe").columns[0].gaps).toEqual([
        { start: 120, end: 150 },
      ]);
      expect(calendarAxis(["2011-12-30"], "Pacific/Apia").columns[0].gaps).toEqual([
        { start: 0, end: 1440 },
      ]);
    });
    it("clips midnight and packs only the overlapping cluster in separate lanes", () => {
      const dates = ["2027-11-06", date];
      const axis = calendarAxis(dates, zone);
      const rows = [
        meeting("a", "06:45", "07:00"),
        meeting("b", "06:55", "07:25"),
        meeting("c", "07:20", "07:40"),
        meeting("d", "07:35", "08:00"),
        meeting("e", "08:00", "08:45"),
      ];
      const daily = byDay(rows.reverse(), dates, zone);
      expect(daily.get(dates[0]).map((r) => r.uid)).toEqual(["a", "b"]);
      const entries = positions(daily.get(date), axis.columns[1]);
      expect(entries.map((r) => [r.booking.uid, r.start, r.lane, r.width])).toEqual([
        ["b", 0, 0, 2],
        ["c", 20, 1, 2],
        ["d", 35, 0, 2],
        ["e", 60, 0, 1],
      ]);
      expect(positions(daily.get(dates[0]), axis.columns[0])[0].end).toBe(1500);
    });
  });
}
