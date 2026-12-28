import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { freshState } from "../src/calendar/model";
import { configure } from "../src/calendar/events";
import { reserve } from "../src/calendar/bookings";
import { iso, MINUTE, weekdays } from "../src/calendar/time";

// The reference is optional for ordinary test runs. Generate its JSONL with
// calendar-recurring.py on a machine with independent IANA zone data.
export default function recurrenceCases() {
  const source = process.env.CALENDAR_REPEATS;
  if (!source) return;
  it("compares full recurring holds with Python zoneinfo and month-end calculations", () => {
    const records = readFileSync(source, "utf8").trim().split("\n");
    const zones = new Set(),
      intervals = new Set();
    let meetings = 0,
      gaps = 0,
      folds = 0,
      problems = 0;
    const examples = [];
    for (const line of records) {
      const [hostZone, time, frequency, interval, expected] = JSON.parse(line);
      const occurrences = expected.length;
      const s = freshState(hostZone);
      const schedule = s.schedules[0];
      schedule.availability = [{ days: weekdays, startTime: "00:00", endTime: "24:00" }];
      const t = expected[0][1] * MINUTE;
      const now = t - 7 * 86400000;
      const e = configure(
        s,
        {
          title: "Study",
          lengthInMinutes: 1,
          slotInterval: 1,
          scheduleId: schedule.id,
          recurrence: { occurrences, frequency, interval },
        },
        now,
      );
      const body = { eventTypeId: e.id, slotStart: iso(t), recurrenceCount: occurrences };
      const held = reserve(s, { body, now, headers: new Headers() }, false);
      zones.add(hostZone);
      intervals.add(frequency + interval);
      expect(held.series.meetings).toHaveLength(occurrences);
      for (const [i, [date, minute, n]] of expected.entries()) {
        const m = held.series.meetings[i];
        meetings++;
        if (!n) gaps++;
        if (n === 2) folds++;
        const start = minute === null ? null : iso(minute * MINUTE);
        const end = minute === null ? null : iso((minute + 1) * MINUTE);
        if (
          m.start !== start ||
          m.end !== end ||
          m.date !== date ||
          m.time !== time ||
          m.held !== (minute !== null) ||
          m.number !== i + 1 ||
          m.changed
        ) {
          problems++;
          if (examples.length < 4)
            examples.push({ hostZone, time, date, frequency, interval, start, actual: m });
        }
      }
    }
    console.log("Independent series", {
      series: records.length,
      zones: zones.size,
      meetings,
      gaps,
      folds,
      problems,
    });
    expect(zones.size).toBe(32);
    expect(intervals.size).toBe(60);
    expect(gaps).toBeGreaterThan(0);
    expect(folds).toBeGreaterThan(0);
    expect(meetings).toBeGreaterThan(23000);
    expect(examples).toEqual([]);
  }, 120000);
}
