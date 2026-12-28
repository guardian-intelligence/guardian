import { describe, it, expect } from "vitest";
import { plotRange, withRange, suggestRange, rowError } from "../src/calendar/weeklyRanges";
import { hm, minutes } from "../src/calendar/time";
export default function weeklyCases() {
  const r = (startTime, endTime) => ({ startTime, endTime });
  const range = r("09:07", "11:27");
  const days = [[range], [r("08:30", "09:07"), r("12:00", "16:00")], [], [], [], [], []];
  const source = { day: 0, index: 0, range, anchor: 600, kind: "move" };
  describe("weekly working hours grid", () => {
    it("normalizes both drawing directions, same-cell gestures and the 24:00 boundary", () => {
      const draw = (a, b) => plotRange({ kind: "add", day: 2, anchor: a }, 5, b);
      expect(draw(400, 732)).toEqual({ day: 2, range: r("06:45", "12:15") });
      expect(draw(732, 400)).toEqual(draw(400, 732));
      expect(draw(100, 102).range).toEqual(r("01:45", "02:00"));
      expect(draw(1439, 1439).range).toEqual(r("23:45", "24:00"));
      expect(draw(1437, -1).range).toEqual(r("00:00", "24:00"));
    });
    it("preserves exact minutes and duration when moving across days and never silently replaces other hours", () => {
      const draft = plotRange(source, 1, 616);
      expect(draft).toMatchObject({
        from: { day: 0, index: 0 },
        day: 1,
        range: r("09:22", "11:42"),
      });
      expect(withRange(days, draft)).toMatchObject({
        error: "",
        days: [[], [days[1][0], draft.range, days[1][1]], [], [], [], [], []],
      });
      expect(withRange(days, plotRange(source, 1, 660)).error).toMatch(/overlap/);
      expect(days[0]).toEqual([range]);
      expect(withRange(days, plotRange(source, 1, 600)).error).toBe("");
      expect(withRange(days, plotRange(source, 0, 600)).days).toEqual(days);
      expect(withRange([Array(10).fill(range)], { day: 0, range }).error).toMatch(/ten/);
      expect(rowError([r("10:00", "10:00")])).toMatch(/end after/);
    });
    it("keeps changes inside the day and resizes just one edge", () => {
      for (let t = -40; t <= 1480; t += 3)
        for (const kind of ["move", "start", "end"]) {
          const { day, range: x } = plotRange({ ...source, kind }, 3, t);
          expect(day).toBe(kind === "move" ? 3 : 0);
          expect(x.startTime < x.endTime && x.startTime >= "00:00" && x.endTime <= "24:00").toBe(
            true,
          );
          if (kind === "move") expect(minutes(x.endTime) - minutes(x.startTime)).toBe(140);
          else
            expect(kind === "start" ? x.endTime : x.startTime).toBe(
              kind === "start" ? range.endTime : range.startTime,
            );
        }
      expect(suggestRange([r("01:00", "24:00")])).toEqual(r("00:00", "01:00"));
      expect(suggestRange([])).toEqual(r("09:00", "17:00"));
      expect(suggestRange(days[1], 705)).toEqual(r(hm(705), "12:00"));
    });
  });
}
