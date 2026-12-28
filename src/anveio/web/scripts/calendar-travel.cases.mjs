import { readFileSync } from "node:fs";
import { candidates } from "../src/calendar/availability";
import { configure } from "../src/calendar/events";
import { freshState } from "../src/calendar/model";
import { hm, weekdays, MINUTE } from "../src/calendar/time";
import { describe, it, expect } from "vitest";
export default function travelCases({ call, ok, post, makeInvite, event, booking, setNow }) {
  const source = process.env.CALENDAR_TRAVEL;
  if (source)
    it("compares scheduled travel with an independent scan of real UTC minutes", () => {
      const lines = readFileSync(source, "utf8").trim().split("\n");
      const pairs = new Set(),
        examples = [];
      let picks = 0,
        optimized = 0,
        problems = 0;
      for (const line of lines) {
        const [
          home,
          dest,
          zone,
          startDate,
          endDate,
          lower,
          upper,
          firstHour,
          lastHour,
          step,
          expected,
        ] = JSON.parse(line);
        pairs.add(home + " " + dest);
        const s = freshState(home);
        s.schedules[0].availability = [
          { days: weekdays, startTime: hm(firstHour * 60), endTime: hm(lastHour * 60) },
        ];
        const now = Date.parse(lower) - 5 * 86400000;
        s.travelSchedules.push({
          id: crypto.randomUUID(),
          version: 1,
          startDate,
          endDate,
          timeZone: dest,
        });
        const e = configure(s, { title: "Travel", lengthInMinutes: step, timeZone: zone }, now);
        picks += expected.length;
        for (const showOptimizedSlots of step === 15 ? [false, true] : [false]) {
          if (showOptimizedSlots) optimized++;
          const grid = candidates(s, { ...e, showOptimizedSlots }, now, lower, upper, step).map(
            (x) => Date.parse(x.start) / MINUTE,
          );
          if (grid.length !== expected.length || grid.some((value, i) => value !== expected[i])) {
            problems++;
            if (examples.length < 3)
              examples.push({
                home,
                dest,
                zone,
                startDate,
                endDate,
                firstHour,
                showOptimizedSlots,
                extra: grid.filter((x) => !expected.includes(x)).slice(0, 4),
                missing: expected.filter((x) => !grid.includes(x)).slice(0, 4),
                actual: grid.length,
                target: expected.length,
              });
          }
        }
      }
      console.log("Independent travel schedules", {
        pairs: pairs.size,
        scenarios: lines.length,
        picks,
        optimized,
        problems,
      });
      expect(pairs.size).toBe(1024);
      expect(optimized).toBeGreaterThan(200);
      expect(picks).toBeGreaterThan(50000);
      expect(examples).toEqual([]);
    }, 120000);
  const path = "!me/travel-schedules",
    from = "2027-01-04",
    to = "2027-01-08";
  const newYork = { startDate: from, endDate: to, timeZone: "America/New_York" };
  const at = (hm, date = from) => date + "T" + hm + ":00.000Z";
  const version = (v = 1) => ({ "if-match": '"' + v + '"' });
  const setBase = async (fields) =>
    ok("!schedules/" + (await ok("!schedules/default")).id, "PATCH", fields);
  const type = (fields = {}) =>
    post("!event-types", { ...event, lengthInMinutes: 60, windowDays: 365, ...fields });
  const starts = async (e, start = from, end = start) =>
    Object.values(
      await ok(
        "slots?format=range&timeZone=UTC&eventTypeId=" + e.id + "&start=" + start + "&end=" + end,
      ),
    )
      .flat()
      .map((x) => x.start);
  const hours = (h, day = from, n = 8) =>
    Array.from({ length: n }, (_, i) => at(String(h + i).padStart(2, "0") + ":00", day));
  describe("personal travel schedules", () => {
    it("moves only the default schedule's working hours, keeping the original schedule, meetings and offered instants", async () => {
      const base = await setBase({ timeZone: "Europe/Berlin" });
      const fixed = await post("!schedules", { name: "Local", timeZone: "Europe/Berlin" });
      const a = await type(),
        b = await type({ title: "Other", scheduleId: fixed.id }),
        c = await type({ title: "Default selected", scheduleId: base.id });
      expect(await starts(a)).toEqual(hours(8));
      const committed = await post("bookings", booking(a.id, at("08:00")));
      const invite = await makeInvite({ options: [at("10:00"), at("11:00")] });
      const trip = await post(path, newYork);
      expect(await starts(a)).toEqual(hours(14));
      expect(await starts(c)).toEqual(hours(14));
      expect(await starts(b, to)).toEqual(hours(8, to));
      expect(await starts(a, to)).toEqual(hours(14, to));
      expect(await starts(a, "2027-01-11")).toEqual(hours(8, "2027-01-11"));
      expect(await ok("!schedules/default")).toEqual(base);
      expect((await ok("!workspace")).bookings.find((x) => x.uid === committed.uid).start).toBe(
        at("08:00"),
      );
      const info = await ok("i/" + invite.id);
      expect(info.options.map((x) => x.start)).toEqual(invite.options);
      for (const response of [
        info,
        await ok("public/anveio"),
        await ok("public/anveio/" + a.slug),
      ]) {
        for (const privateValue of [trip.id, newYork.timeZone, "travelSchedules"])
          expect(JSON.stringify(response)).not.toContain(privateValue);
      }
      expect((await post("bookings", booking(invite.id, at("10:00")))).start).toBe(at("10:00"));
      expect((await call("bookings", "POST", booking(a.id, at("09:00")))).status).toBe(409);
      expect((await post("bookings", booking(a.id, at("21:00")))).start).toBe(at("21:00"));
    });
    it("guards access and concurrent edits, rejects overlaps and removes completed trips from the list", async () => {
      expect((await call(path.slice(1))).status).toBe(401);
      expect((await call(path.slice(1), "POST", newYork)).status).toBe(401);
      for (const patch of [
        { startDate: "2026-12-31" },
        { startDate: "2027-02-29" },
        { endDate: "2027-01-02" },
        { timeZone: "Elsewhere" },
        { other: true },
      ]) {
        expect((await call(path, "POST", { ...newYork, ...patch })).status).toBe(422);
      }
      const open = await post(path, { ...newYork, startDate: "2027-01-11", endDate: null });
      const trip = await post(path, newYork);
      expect((await ok(path)).items).toEqual([trip, open]);
      const edit = path + "/" + trip.id;
      expect(await ok(edit)).toEqual(trip);
      expect((await call(edit.slice(1))).status).toBe(401);
      expect((await call(path, "POST", newYork)).status).toBe(409);
      expect((await call(edit, "PATCH", { endDate: null }, version())).status).toBe(409);
      for (const headers of [{}, { "if-match": '""' }, version(2)]) {
        expect((await call(edit, "DELETE", {}, headers)).status).toBe(412);
        expect((await call(edit, "PATCH", { timeZone: "UTC" }, headers)).status).toBe(412);
      }
      setNow(at("04:59"));
      expect((await ok(path)).currentTimeZone).toBe("UTC");
      setNow(at("05:00"));
      expect((await ok(path)).currentTimeZone).toBe(newYork.timeZone);
      setNow(at("09:00", "2027-01-05"));
      const changed = await ok(edit, "PATCH", { endDate: "2027-01-06" }, version());
      expect(changed.version).toBe(2);
      expect((await call(edit, "DELETE", {}, version())).status).toBe(412);
      setNow(at("05:00", "2027-01-07"));
      expect(await ok(path)).toMatchObject({ currentTimeZone: "UTC", items: [open] });
      expect((await call(edit)).status).toBe(404);
      setNow(at("11:00", "2027-03-01"));
      expect((await ok(path)).currentTimeZone).toBe(newYork.timeZone);
      await ok(path + "/" + open.id, "DELETE", {}, version());
      expect((await ok(path)).items).toEqual([]);
    });
    it("rechecks held starts and uses destination overrides in time suggestions and the week picker", async () => {
      await setBase({ overrides: [{ date: from, startTime: "10:00", endTime: "12:00" }] });
      const e = await type({ showOptimizedSlots: true });
      const hold = await post("slots/reservations", { slotStart: at("10:00"), eventTypeId: e.id });
      await post(path, newYork);
      expect(
        (
          await call("bookings", "POST", {
            ...booking(e.id, at("10:00")),
            reservationUid: hold.uid,
          })
        ).status,
      ).toBe(409);
      expect(await starts(e)).toEqual([at("15:00"), at("16:00")]);
      const q = "?from=" + from + "&lengthInMinutes=60&timeZone=UTC&interval=30";
      const found = await ok("!invites/suggestions" + q + "&days=1");
      expect(found.starts).toEqual([at("15:00"), at("15:30"), at("16:00")]);
      const week = await ok("!invites/week" + q);
      expect(
        week.filter((w) => w.start.startsWith(from) && w.withinHours).map((w) => w.start),
      ).toEqual(found.starts);
      await post("!busy", { start: at("15:05"), end: at("15:15") });
      await post("!busy", { start: at("16:45"), end: at("17:00") });
      expect(await starts(e)).toEqual([at("15:15")]);
    });
    it("rejects adjacent trip dates with overlapping real hours and excludes home days replaced across the date line", async () => {
      const west = { ...newYork, timeZone: "Pacific/Pago_Pago", endDate: from };
      const east = { ...newYork, timeZone: "Pacific/Kiritimati", startDate: "2027-01-05" };
      await setBase({ timeZone: east.timeZone });
      await post(path, west);
      expect((await call(path, "POST", east)).status).toBe(409);
      const e = await type();
      const range = await starts(e, "2027-01-03", "2027-01-06");
      expect(range).toEqual([
        ...hours(20, from, 4),
        ...hours(0, "2027-01-05", 4),
        ...hours(19, "2027-01-05", 5),
        ...hours(0, "2027-01-06", 3),
      ]);
      const optimized = await type({ title: "Optimized", showOptimizedSlots: true });
      expect(await starts(optimized, "2027-01-03", "2027-01-06")).toEqual(range);
      expect(
        (await call("bookings", "POST", booking(e.id, at("20:00", "2027-01-03")))).status,
      ).toBe(409);
    });
    it("uses real local occurrences at a gap, a fold and a half-hour offset change", async () => {
      await setBase({ availability: [{ days: ["Sunday"], startTime: "01:00", endTime: "04:00" }] });
      const e = await type({ lengthInMinutes: 30 });
      for (const [date, timeZone, firstSlot, count] of [
        ["2027-03-14", newYork.timeZone, "2027-03-14T06:00:00Z", 4],
        ["2027-11-07", newYork.timeZone, "2027-11-07T05:00:00Z", 8],
        ["2027-10-03", "Australia/Lord_Howe", "2027-10-02T14:30:00Z", 5],
      ]) {
        await post(path, { timeZone, startDate: date, endDate: date });
        const before = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
        const list = await starts(e, before, date);
        expect(list).toEqual(
          Array.from({ length: count }, (_, i) =>
            new Date(Date.parse(firstSlot) + i * 1800000).toISOString(),
          ),
        );
      }
    });
  });
}
