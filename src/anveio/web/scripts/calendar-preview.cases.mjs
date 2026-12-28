import { describe, it, expect } from "vitest";
export default function previewCases({
  call,
  ok,
  post,
  makeInvite,
  first,
  next,
  booking,
  event,
  advance,
}) {
  const query = (starts, fields = {}) => {
    const params = new URLSearchParams({ lengthInMinutes: 30, ...fields });
    for (const start of starts) params.append("start", start);
    return "!invites/availability?" + params;
  };
  const inspect = (...args) => ok(query(...args));
  const at = (t) => "2027-01-04T" + t + ":00.000Z";
  const open = "!invites/availability/open";
  describe("one-off organizer conflict preview", () => {
    it("keeps schedule hours advisory across zones, validates all input and never stores a preview", async () => {
      const starts = [at("09:00"), at("08:30"), at("16:45"), at("16:30")];
      const options = await inspect(starts, { timeZone: "Asia/Kathmandu" });
      expect(options.map((o) => o.start)).toEqual(starts);
      expect(options.map((o) => o.withinHours)).toEqual([true, false, false, true]);
      expect(options.every((o) => o.available && o.restrictions.length === 0)).toBe(true);
      const closed = query([first]).slice(1);
      expect((await call(closed)).status).toBe(401);
      expect((await call(open.slice(1))).status).toBe(401);
      for (const path of [
        query([]),
        query([first, first]),
        query(["bad"]),
        query([first.slice(0, 17) + "01Z"]),
        query([first], { lengthInMinutes: 1441 }),
        query([first], { lengthInMinutes: 0 }),
        query([first], { timeZone: "Invalid/Time" }),
        query([first], { afterEventBuffer: "x" }),
        query(
          Array.from({ length: 49 }, (_, i) =>
            new Date(Date.parse(first) + i * 60000).toISOString(),
          ),
        ),
      ])
        expect((await call(path)).status).toBe(422);
      expect(await ok("!invites")).toHaveLength(0);
      const row = await makeInvite({ options: [starts[1]] });
      expect((await ok("i/" + row.id)).options[0].start).toBe(starts[1]);
    });
    it("checks the exact schedule, ignores the current invite's own reserved options and blocks guest holds", async () => {
      const schedule = await post("!schedules", {
        name: "Different schedule",
        timeZone: "UTC",
        availability: [],
        overrides: [{ date: "2027-01-04", startTime: "15:30", endTime: "16:30" }],
      });
      const e = await makeInvite({ scheduleId: schedule.id, beforeEventBuffer: 10 });
      const fields = { eventTypeId: e.id };
      expect((await inspect([first]))[0].restrictions).toEqual(["PROPOSAL"]);
      expect(await inspect([first, next], fields)).toMatchObject([
        { available: true, withinHours: true },
        { available: true, withinHours: false },
      ]);
      await post("!busy", {
        title: "Confidential call",
        start: at("15:45"),
        end: at("15:55"),
        scheduleId: schedule.id,
      });
      expect((await inspect([first], fields))[0].restrictions).toEqual(["BUSY"]);
      expect((await inspect([first], { ...fields, beforeEventBuffer: 5 }))[0].available).toBe(true);
      expect((await call("!invites/" + e.id, "PATCH", { title: "Still busy" })).status).toBe(409);
      await post("slots/reservations", { eventTypeId: e.id, slotStart: next });
      expect((await inspect([next], fields))[0].restrictions).toEqual(["HOLD"]);
      const status = await ok(open);
      expect(status).toMatchObject([
        { id: e.id, version: e.version, options: [{ available: false }, { available: false }] },
      ]);
      expect(JSON.stringify(status)).not.toMatch(/Confidential|Different schedule|Design review/);
      advance(6);
      expect((await ok(open))[0].options[1].available).toBe(true);
      await post("bookings", booking(e.id, next));
      expect(await ok(open)).toHaveLength(0);
      expect((await call(query([next], fields))).status).toBe(409);
    });
    it("agrees with the writer on limits, bookings, buffers, time off, and valid one-off exceptions", async () => {
      const time = at("10:00");
      const e = await makeInvite({ options: [time], afterEventBuffer: 15 });
      await post("bookings", booking(e.id, time));
      const [overlap, buffer, free] = await inspect([time, at("10:35"), at("10:45")]);
      expect(overlap.restrictions).toEqual(["CONFLICT"]);
      expect(buffer.restrictions).toEqual(["BUFFER"]);
      expect(free.available).toBe(true);
      const [touching] = await inspect([at("09:30")], { afterEventBuffer: 1 });
      expect(touching.restrictions).toEqual(["BUFFER"]);
      await ok("!me/booking-limits", "PATCH", { perDay: 1 });
      await post("!me/ooo", { start: "2027-01-05", end: "2027-01-05" });
      const [limited, away, past, notice] = await inspect(
        [first, next, "2026-12-31T23:59:00Z", "2027-01-01T00:30:00Z"],
        { minimumBookingNotice: 30 },
      );
      expect(limited.restrictions).toEqual(["HOST_LIMIT"]);
      expect(away.restrictions).toEqual(["AWAY"]);
      expect(past.restrictions).toEqual(["PAST"]);
      expect(notice.restrictions).toEqual(["NOTICE"]);
      expect((await call("!invites", "POST", { ...event, options: [first] })).status).toBe(409);
      const link = await post("!event-types", event);
      expect((await call(query([next], { eventTypeId: link.id }))).status).toBe(404);
    });
    it("distinguishes repeated hours and honors selected calendar intervals", async () => {
      const starts = ["2027-11-07T08:30:00Z", "2027-11-07T09:30:00Z"];
      await post("!calendars/ics-feed/save", {
        name: "Personal",
        timeZone: "UTC",
        ical: [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:private",
          "DTSTART:20271107T083000Z",
          "DURATION:PT30M",
          "END:VEVENT",
          "END:VCALENDAR",
          "",
        ].join("\r\n"),
      });
      const rows = await inspect(starts, { timeZone: "America/Los_Angeles" });
      expect(rows).toMatchObject([
        { available: false, restrictions: ["CALENDAR"] },
        { available: true },
      ]);
      expect((await call("!invites", "POST", { ...event, options: starts })).status).toBe(409);
      const e = await makeInvite({ options: [starts[1]] });
      expect((await ok("i/" + e.id)).options).toHaveLength(1);
    });
  });
}
