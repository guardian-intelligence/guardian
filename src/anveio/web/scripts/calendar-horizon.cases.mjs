import { readFileSync } from "node:fs";
import { freshState } from "../src/calendar/model";
import { configure } from "../src/calendar/events";
import { candidates, choose } from "../src/calendar/availability";
import { describe, it, expect } from "vitest";
import { dayAt, weekdays } from "../src/calendar/time";

export default function horizonCases({ call, ok, post, event, booking, setNow, request }) {
  const matrix = process.env.CALENDAR_HORIZONS;
  if (matrix) {
    it("compares booking windows with Python calendar ranks across independent zone pairs", () => {
      const lines = readFileSync(matrix, "utf8").trim().split("\n");
      const stamp = (minute) => new Date(minute * 60000).toISOString();
      const pairs = new Set(),
        issues = [];
      let total = 0,
        rejected = 0,
        granted = 0,
        problems = 0;
      for (const line of lines) {
        const [
          home,
          zone,
          minute,
          current,
          active,
          notice,
          type,
          rolling,
          value,
          busy,
          expected,
          denied,
        ] = JSON.parse(line);
        const now = minute * 60000;
        const s = freshState(home);
        s.schedules[0].availability = [
          { days: active.map((i) => weekdays[i]), startTime: "09:00", endTime: "10:30" },
        ];
        s.busy = busy.map(([a, b]) => ({ start: stamp(a), end: stamp(b) }));
        const e = configure(
          s,
          {
            title: "Office hours",
            lengthInMinutes: 30,
            timeZone: zone,
            minimumBookingNotice: notice,
            bookingWindow: { type, value, rolling },
          },
          now,
        );
        pairs.add(home + "-" + zone);
        const entries = candidates(s, e, now, current, dayAt(current, 60), 30).map(
          (t) => Date.parse(t.start) / 60000,
        );
        total += expected.length;
        if (JSON.stringify(entries) !== JSON.stringify(expected)) {
          problems++;
          if (issues.length < 3)
            issues.push({
              zone,
              home,
              current,
              type,
              rolling,
              value,
              expected: expected.length,
              actual: entries.length,
              missing: expected.filter((x) => !entries.includes(x)).slice(0, 3),
              extra: entries.filter((x) => !expected.includes(x)).slice(0, 3),
            });
        }
        if (expected.length) {
          const slot = stamp(expected.at(-1));
          expect(choose(s, e, now, slot, 30).start).toBe(slot);
          granted++;
        }
        if (denied.length) {
          const slot = stamp(denied[0]);
          expect(() => choose(s, e, now, slot, 30)).toThrow();
          rejected++;
        }
      }
      console.log("Independent booking windows", {
        pairs: pairs.size,
        total,
        granted,
        rejected,
        problems,
      });
      expect(pairs.size).toBe(1024);
      expect(total).toBeGreaterThan(10000);
      expect(rejected).toBeGreaterThan(500);
      expect(granted).toBeGreaterThan(900);
      expect(issues).toEqual([]);
    }, 120000);
  }

  const base = "2027-01-01",
    day = (i) => dayAt(base, i),
    at = (i) => day(i) + "T09:00:00.000Z";
  const window = (value = 3, rolling = true, type = "calendarDays") => ({ type, value, rolling });
  const schedule = (days = ["Monday"], endTime = "09:30") =>
    post("!schedules", {
      name: "Windows",
      timeZone: "UTC",
      availability: [{ days, startTime: "09:00", endTime }],
    });
  const create = async (bookingWindow = window(), days, more = {}) =>
    post("!event-types", {
      ...event,
      scheduleId: (await schedule(days)).id,
      bookingWindow,
      ...more,
    });
  const dates = (e, q = "") => ok("slots?format=days&eventTypeId=" + e.id + q);
  const edit = (e, patch) => ok("!event-types/" + e.id, "PATCH", patch);
  const hold = (e, i) => ({ eventTypeId: e.id, slotStart: at(i) });
  const place = (e, i) => post("slots/reservations", hold(e, i));
  const release = (r) => ok("slots/reservations/" + r.uid, "DELETE");
  const claim = (e, i) => call("bookings", "POST", booking(e.id, at(i)));
  const tag = { "cal-api-version": "2026-06-12" };
  describe("Personal booking windows", () => {
    it("keeps three available Mondays in the window across holds, changes, cancellations and calendar blocks", async () => {
      const e = await create();
      expect(await dates(e)).toEqual([3, 10, 17].map(day));
      const first = await place(e, 3);
      expect(await dates(e)).toEqual([10, 17, 24].map(day));
      await release(first);
      expect(await dates(e)).toEqual([3, 10, 17].map(day));
      const booked = await post("bookings", booking(e.id, at(10)));
      expect(await dates(e)).toEqual([3, 17, 24].map(day));
      await post("!bookings/" + booked.uid + "/cancel", {});
      await post("!busy", { title: "Personal conflict", start: at(3), end: day(3) + "T09:15:00Z" });
      expect(await dates(e)).toEqual([10, 17, 24].map(day));
      expect((await claim(e, 31)).status).toBe(409);
      expect((await claim(e, 24)).status).toBe(201);
    });
    it("checks the same window for direct claims, narrow requests, suggestions and dates across midnight", async () => {
      const e = await create(window(2));
      expect(await dates(e, "&timeZone=Pacific/Honolulu")).toEqual([2, 9].map(day));
      expect(await dates(e, "&start=" + day(10) + "&end=" + day(33))).toEqual([day(10)]);
      expect(await dates(e, "&displayFrom=" + day(17))).toEqual([]);
      expect((await call("slots/reservations", "POST", hold(e, 17))).status).toBe(409);
      expect((await claim(e, 17)).status).toBe(409);
      const restricted = (starts) => ({
        maxUsageCount: 1,
        timeOptions: { starts, lengthInMinutes: 30 },
      });
      const path = "!event-types/" + e.id + "/private-links";
      expect((await call(path, "POST", restricted([at(17)]))).status).toBe(409);
      const link = await post(path, restricted([at(10)]));
      expect((await ok("i/" + link.id)).options.map((o) => o.start)).toEqual([at(10)]);
    });
    it("keeps a specific held offer when an earlier date reopens, without expanding other choices", async () => {
      const e = await create(window(1));
      const left = await place(e, 3),
        right = await place(e, 10);
      await release(left);
      expect(await dates(e)).toEqual([day(3)]);
      expect((await claim(e, 17)).status).toBe(409);
      expect(
        (await post("bookings", { ...booking(e.id, at(10)), reservationUid: right.uid })).start,
      ).toBe(at(10));
    });
    it("uses all open times on each date and counts from scratch at the chosen duration", async () => {
      const s = await schedule(["Monday"], "10:00");
      const e = await post("!event-types", {
        ...event,
        scheduleId: s.id,
        lengthInMinutesOptions: [60],
        bookingWindow: window(1),
      });
      await post("!busy", { title: "Call", start: at(3), end: day(3) + "T09:30:00Z" });
      expect(await dates(e)).toEqual([day(3)]);
      expect(await dates(e, "&duration=60")).toEqual([day(10)]);
      await post("bookings", booking(e.id, day(3) + "T09:30:00Z"));
      expect((await ok("slots?eventTypeId=" + e.id))[day(10)]).toHaveLength(2);
    });
    it("counts calendar dates inclusively from today and weekdays through the weekend", async () => {
      const e = await create(window(2, false), weekdays);
      expect(await dates(e)).toEqual([0, 1].map(day));
      await edit(e, { bookingWindow: window(2, false, "businessDays") });
      expect(await dates(e)).toEqual([0, 1, 2, 3].map(day));
      setNow(day(1) + "T00:00:00Z");
      expect(await dates(e)).toEqual([1, 2, 3, 4].map(day));
      setNow(day(1) + "T10:00:00Z");
      await edit(e, { bookingWindow: window(1, true, "businessDays") });
      expect(await dates(e)).toEqual([2, 3].map(day));
      await edit(e, { bookingWindow: window(1) });
      expect(await dates(e)).toEqual([day(2)]);
    });
    it("stops after 61 dates even for direct lookups, and does not bypass the range in another zone", async () => {
      const e = await create(window(61), weekdays);
      expect(await dates(e)).toHaveLength(61);
      expect((await claim(e, 61)).status).toBe(409);
      expect((await claim(e, 60)).status).toBe(201);
      await edit(e, { bookingWindow: { type: "range", value: [day(700), day(701)] } });
      expect(await dates(e)).toEqual([700, 701].map(day));
      expect(await dates(e, "&timeZone=Pacific/Honolulu")).toEqual([699, 700].map(day));
      expect((await claim(e, 702)).status).toBe(409);
      await edit(e, { bookingWindow: { disabled: true } });
      expect((await claim(e, 702)).status).toBe(201);
      await edit(e, { bookingWindow: null, windowDays: 2, from: null, to: null });
      expect(await dates(e)).toEqual([0, 1].map(day));
    });
    it("returns empty availability after a fixed range closes and keeps rejecting reversed client ranges", async () => {
      const e = await create({ type: "range", value: [day(0), day(3)] }, weekdays);
      expect(await dates(e)).toHaveLength(4);
      setNow(day(4) + "T00:00:00Z");
      expect(await dates(e)).toEqual([]);
      expect(await ok("slots?eventTypeId=" + e.id)).toEqual({});
      expect(
        (await call("slots?eventTypeId=" + e.id + "&start=" + day(5) + "&end=" + day(2))).status,
      ).toBe(422);
    });
    it("respects notice, seat capacity, the first slot constraint and booking limits", async () => {
      const e = await create(window(1), weekdays, {
        minimumBookingNotice: 600,
        onlyShowFirstAvailableSlot: true,
        bookingLimitsCount: { day: 1 },
      });
      expect(await dates(e)).toEqual([day(1)]);
      await post("bookings", booking(e.id, at(1)));
      expect(await dates(e)).toEqual([day(2)]);
      const other = await create(window(1), weekdays, {
        title: "Seats",
        slug: "seats",
        seats: { seatsPerTimeSlot: 2, showAvailabilityCount: true, showAttendeeInfo: false },
      });
      await post("bookings", booking(other.id, at(0)));
      expect(await dates(other)).toEqual([day(0)]);
      const guest = {
        ...booking(other.id, at(0)),
        attendee: { name: "Casey", email: "casey@example.test", timeZone: "UTC" },
      };
      await post("bookings", guest);
      expect(await dates(other)).toEqual([day(2)]);
    });
    it("resets limits, seats, confirmation and repeat policies explicitly", async () => {
      const e = await create(window(1), weekdays, {
        seats: { seatsPerTimeSlot: 2, disabled: false },
        confirmationPolicy: { type: "always" },
        bookingLimitsDuration: { week: 45 },
        bookingLimitsCount: { month: 3 },
      });
      const off = { disabled: true };
      const updated = await edit(e, {
        bookingLimitsCount: off,
        bookingLimitsDuration: off,
        seats: off,
        confirmationPolicy: off,
        recurrence: { frequency: "weekly", interval: 1, occurrences: 3, disabled: false },
      });
      expect(updated).toMatchObject({
        seats: null,
        confirmationPolicy: null,
        bookingLimitsCount: { month: 0 },
        bookingLimitsDuration: { week: 0 },
        recurrence: { occurrences: 3 },
      });
      expect((await edit(e, { recurrence: off })).recurrence).toBeNull();
      expect(
        (await call("!event-types/" + e.id, "PATCH", { bookingLimitsCount: { ...off, week: 4 } }))
          .status,
      ).toBe(422);
    });
    it("rejects conflicting layouts, malformed limits and date windows on one-off invites", async () => {
      for (const bookingWindow of [
        window(-1),
        window(62),
        window(261, false, "businessDays"),
        window(3.5),
        { type: "range", value: [day(6)] },
        { type: "range", value: [day(6), day(3)] },
        { type: "range", value: [day(0), day(366)] },
        { type: "range", value: [day(0), "2027-02-29"] },
        { disabled: false },
        { ...window(), disabled: true },
      ]) {
        expect((await call("!event-types", "POST", { ...event, bookingWindow })).status).toBe(422);
      }
      expect((await call("!invites", "POST", { ...request, bookingWindow: window() })).status).toBe(
        422,
      );
      for (const more of [
        { bookerLayouts: { defaultLayout: "column", enabledLayouts: ["month"] } },
        { bookerLayouts: { defaultLayout: "week", enabledLayouts: ["week", "week"] } },
        { bookerLayouts: { defaultLayout: "week", enabledLayouts: ["week"] }, layouts: ["month"] },
      ]) {
        expect((await call("!event-types", "POST", { ...event, ...more }, tag)).status).toBe(422);
      }
    });
    it("accepts the documented layout object, orders the default first and leaves invite text write-only", async () => {
      const body = {
        ...event,
        bookingWindow: window(7, false),
        bookerLayouts: { defaultLayout: "week", enabledLayouts: ["month", "week"] },
        calendarInvites: { host: { mode: "custom", template: "Private agenda" } },
      };
      const saved = await post("!event-types", body, tag);
      expect(saved.bookerLayouts).toEqual({
        defaultLayout: "week",
        enabledLayouts: ["week", "month"],
      });
      expect(saved.layouts).toEqual(["week", "month"]);
      expect((await ok("public/anveio/" + saved.slug)).layouts).toEqual(["week", "month"]);
      expect(JSON.stringify(saved)).not.toContain("Private agenda");
      expect((await ok("!event-types/" + saved.id + "/calendar-invites")).host.template).toBe(
        "Private agenda",
      );
      const edited = await ok(
        "!event-types/" + saved.id,
        "PATCH",
        { bookerLayouts: { defaultLayout: "column", enabledLayouts: ["month", "column"] } },
        tag,
      );
      expect(edited.layouts).toEqual(["column", "month"]);
    });
  });
}
