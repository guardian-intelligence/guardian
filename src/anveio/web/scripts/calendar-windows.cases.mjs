import { describe, it, expect } from "vitest";
import { wall, instants, dayAt } from "../src/calendar/time";

export default function windowsCases({ ok, post, call, event }) {
  describe("visitor dates and visible time windows", () => {
    it("indexes a full year with a minute grid, keeping visible windows exact and bounded", async () => {
      const e = await post("!event-types", {
        ...event,
        windowDays: 366,
        slotInterval: 1,
        lengthInMinutes: 1,
      });
      const path = "slots?eventTypeId=" + e.id + "&timeZone=Asia/Kathmandu";
      const start = performance.now();
      const dates = await ok(path + "&format=days");
      const indexMs = performance.now() - start;
      expect(dates.length).toBeGreaterThan(250);
      const first = dates[0];
      const then = performance.now();
      const single = await ok(path + "&format=range&displayFrom=" + first);
      const pageMs = performance.now() - then;
      expect(Object.keys(single)).toEqual([first]);
      expect(single[first]).toHaveLength(480);
      expect(single[first].at(-1).start).toBe(first + "T16:59:00.000Z");
      const week = await ok(path + "&format=range&displayFrom=" + first + "&displayDays=7");
      expect(Object.keys(week)).toEqual(dates.slice(0, 5));
      const legacy = await ok(
        path + "&start=" + first + "&end=" + dayAt(first, 6) + "&format=range",
      );
      expect(week).toEqual(legacy);
      if (process.env.CALENDAR_BENCHMARK)
        console.log({
          dates: dates.length,
          slots: dates.length * 480,
          indexMs,
          pageMs,
          dayBytes: JSON.stringify(single).length,
          datesBytes: JSON.stringify(dates).length,
        });
      expect((await call(path + "&format=range&displayDays=7")).status).toBe(422);
      expect((await call(path + "&format=range&displayDays=8&displayFrom=" + first)).status).toBe(
        422,
      );
      expect((await call(path + "&format=range&displayFrom=2027-02-29")).status).toBe(422);
    }, 30000);
    it("keeps both folds, respects first-only selection and separates dates across the date line", async () => {
      const s = await post("!schedules", {
        name: "Sunday",
        timeZone: "America/Los_Angeles",
        availability: [{ days: ["Sunday"], startTime: "00:00", endTime: "04:00" }],
      });
      const e = await post("!event-types", { ...event, windowDays: 366, scheduleId: s.id });
      const path =
        "slots?eventTypeId=" +
        e.id +
        "&start=2027-11-07&end=2027-11-07&timeZone=America/Los_Angeles";
      expect(await ok(path + "&format=days")).toEqual(["2027-11-07"]);
      const fall = (await ok(path + "&displayFrom=2027-11-07&format=range"))["2027-11-07"];
      expect(fall).toHaveLength(10);
      expect(fall.filter((x) => wall(x.start, s.timeZone).time === "01:30")).toHaveLength(2);
      await ok("!event-types/" + e.id, "PATCH", { onlyShowFirstAvailableSlot: true });
      expect((await ok(path + "&format=range"))["2027-11-07"]).toHaveLength(1);
      expect(
        await ok(path.replace("start=2027-11-07", "start=2027-11-07T08:00:00Z") + "&format=days"),
      ).toEqual([]);
      const far = await post("!schedules", {
        name: "After midnight",
        timeZone: "Pacific/Kiritimati",
        availability: [{ days: ["Monday"], startTime: "00:00", endTime: "01:00" }],
      });
      const link = await post("!event-types", {
        title: "Next day",
        lengthInMinutes: 30,
        scheduleId: far.id,
      });
      const query =
        "slots?eventTypeId=" +
        link.id +
        "&start=2027-01-04&end=2027-01-04&timeZone=Pacific/Pago_Pago";
      expect(await ok(query + "&format=days")).toEqual(["2027-01-02"]);
      expect((await ok(query + "&displayFrom=2027-01-02"))["2027-01-02"]).toHaveLength(2);
      expect(await ok(query + "&displayFrom=2027-01-04")).toEqual({});
    });
    it("matches native IANA conversions before, during and after changes to local clocks", () => {
      const trials = [
        ["America/Los_Angeles", "2027-03-14"],
        ["America/New_York", "2027-11-07"],
        ["Australia/Lord_Howe", "2027-04-04"],
        ["Australia/Lord_Howe", "2027-10-03"],
        ["Asia/Kathmandu", "2027-03-01"],
        ["Pacific/Apia", "2011-12-30"],
        ["Africa/Casablanca", "2027-03-14"],
        ["Pacific/Chatham", "2027-04-04"],
      ];
      for (const [zone, date] of trials) {
        const native = new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        });
        const origin = Date.parse(date + "T00:00:00Z");
        const misses = [];
        for (let n = -1440; n < 2880; n += 17) {
          const t = origin + n * 60000;
          const parts = Object.fromEntries(native.formatToParts(t).map((p) => [p.type, p.value]));
          const target = {
            date: parts.year + "-" + parts.month + "-" + parts.day,
            time: parts.hour + ":" + parts.minute,
          };
          const value = wall(t, zone);
          if (
            value.date !== target.date ||
            value.time !== target.time ||
            !instants(target.date, target.time, zone).includes(t)
          )
            misses.push({ t, target, value });
        }
        expect(misses).toEqual([]);
      }
      expect(instants("2011-12-30", "12:00", "Pacific/Apia")).toEqual([]);
      expect(instants("2027-02-29", "12:00", "UTC")).toEqual([]);
    });
  });
}
