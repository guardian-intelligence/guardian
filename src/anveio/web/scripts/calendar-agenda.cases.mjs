import { describe, expect, it } from "vitest";
import { readSnapshot } from "../src/calendar/importCalendar";
import { calendarAxis, positions } from "../src/calendar/bookingGrid";
import { dayBoundary, iso } from "../src/calendar/time";
const path = "!calendars/agenda";
const range = path + "?dateFrom=2027-01-04&dateTo=2027-01-05";
const calendar = (...lines) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:private",
    ...lines,
    "SUMMARY:External subject",
    "DESCRIPTION:Not needed",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

export default function agendaCases({
  ok,
  post,
  call,
  booking,
  makeInvite,
  first,
  next,
  advance,
  setNow,
}) {
  describe("private calendar overlays", () => {
    it("checks booking and proposal changes without sending a second workspace", async () => {
      const get = () => ok("!workspace/revision");
      const before = await get();
      expect(before).toBe((await ok("!workspace")).revision);
      expect((await call("workspace/revision")).status).toBe(401);
      const e = await makeInvite();
      const after = await get();
      expect(after).not.toBe(before);
      const b = await post("bookings", booking(e.id));
      const booked = await get();
      expect(booked).not.toBe(after);
      expect(booked).toBe((await ok("!workspace")).revision);
      expect(booked).toHaveLength(43);
      await post("!bookings/" + b.uid + "/cancel", {});
      expect(await get()).not.toBe(booked);
    });
    it("updates Home across organizer midnight and the meeting end without a booking edit", async () => {
      const e = await makeInvite();
      const b = await post("bookings", booking(e.id));
      await ok("!me", "PATCH", { timeZone: "America/New_York" });
      const get = () => ok("!workspace?view=home");
      setNow("2027-01-04T04:59:59.999Z");
      const before = await get();
      expect(before).toMatchObject({ today: 0, upcoming: 1 });
      setNow("2027-01-04T05:00:00.000Z");
      const today = await get();
      expect(today.revision).not.toBe(before.revision);
      expect(today).toMatchObject({ today: 1, upcoming: 1 });
      expect(today.revision).toBe(await ok("!workspace/revision"));
      setNow(b.end);
      const done = await get();
      expect(done.revision).not.toBe(today.revision);
      expect(done).toMatchObject({ today: 0, upcoming: 0, next: [] });
    });
    it("only responds to bounded private reads", async () => {
      expect((await call(range.slice(1))).status).toBe(401);
      expect((await call(path)).status).toBe(422);
      expect((await call(path + "?dateFrom=2027-01-04&dateTo=2027-02-15")).status).toBe(422);
      expect((await call(path + "?dateFrom=2027-01-05&dateTo=2027-01-03")).status).toBe(422);
      expect(await ok(path + "?dateFrom=2027-01-04&dateTo=2027-02-14")).toEqual({
        blocks: [],
        coverage: [],
      });
    });
    it("replaces an option with a guest hold and then just the buffers without leaking references", async () => {
      const e = await makeInvite({ beforeEventBuffer: 5, afterEventBuffer: 10 });
      const offered = (await ok(range)).blocks;
      expect(offered.map((v) => v.kind)).toEqual(["option", "option"]);
      expect(offered[0]).toMatchObject({
        start: "2027-01-04T15:55:00.000Z",
        end: "2027-01-04T16:40:00.000Z",
        inviteId: e.id,
      });
      const hold = await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
      const held = (await ok(range)).blocks;
      expect(held.map((v) => v.kind)).toEqual(["hold", "option"]);
      expect(held[0].expiresAt).toBe(hold.expiresAt);
      expect(JSON.stringify(held)).not.toContain(hold.uid);
      advance(30);
      expect((await ok(range)).blocks.map((v) => v.kind)).toEqual(["option", "option"]);
      const b = await post("bookings", booking(e.id, next));
      const chosen = (await ok(range)).blocks;
      expect(chosen.map((v) => v.kind)).toEqual(["buffer", "buffer"]);
      expect(chosen.map((v) => v.bookingUid)).toEqual([b.uid, b.uid]);
      expect(chosen[0].end).toBe(next);
      expect(chosen[1].start).toBe(b.end);
      expect(JSON.stringify(chosen)).not.toContain(b.receiptId);
      expect(JSON.stringify(chosen)).not.toContain(b.attendee.name);
      await post("!bookings/" + b.uid + "/cancel", {});
      expect((await ok(range)).blocks).toEqual([]);
    });
    it("shows only selected calendars, trims the date range, and warns when the recurrence window runs out", async () => {
      const x = await post("!calendars/ics-feed/save", {
        name: "Imported work",
        timeZone: "UTC",
        ical: calendar("DTSTART:20270104T150000Z", "DURATION:PT20M", "RRULE:FREQ=WEEKLY;BYDAY=MO"),
      });
      const hidden = await post("!calendars", {
        name: "Not selected",
        timeZone: "UTC",
        selected: false,
      });
      await post("!calendars/" + hidden.id + "/events", {
        title: "Not in use",
        start: first,
        end: next,
      });
      await post("!calendars/anveio/events", {
        title: "Personal outing",
        start: first,
        end: "2027-01-04T16:22:00Z",
        location: "Private office",
        description: "Private description",
      });
      await post("!busy", { title: "Lunch", start: next, end: "2027-01-05T17:00:00Z" });
      await post("!busy", {
        title: "After",
        start: "2027-01-06T00:00:00Z",
        end: "2027-01-06T01:00:00Z",
      });
      const slots = await ok(range);
      expect(slots.blocks.map((v) => [v.kind, v.title])).toEqual([
        ["imported", "Imported work"],
        ["calendar", "Personal outing"],
        ["busy", "Lunch"],
      ]);
      expect(JSON.stringify(slots)).not.toMatch(/External subject|Private |Not needed|Not in use/);
      const later = path + "?dateFrom=2028-05-01&dateTo=2028-05-31";
      expect((await ok(later)).coverage).toEqual([{ name: "Imported work", through: x.through }]);
      await ok("!selected-calendars?externalId=" + x.id + "&integration=ics-feed", "DELETE");
      expect((await ok(later)).coverage).toEqual([]);
      expect((await ok(range)).blocks).toHaveLength(2);
    });
    it("respects a missing local midnight, a repeated midnight and a skipped date", async () => {
      const zone = "America/Santiago";
      expect(iso(dayBoundary("2027-09-05", zone))).toBe("2027-09-05T04:00:00.000Z");
      expect(iso(dayBoundary("2027-11-07", "America/Havana"))).toBe("2027-11-07T04:00:00.000Z");
      const skipped = "Pacific/Apia";
      expect(dayBoundary("2011-12-30", skipped)).toBe(dayBoundary("2011-12-31", skipped));
      const date = "?dateFrom=2011-12-30&dateTo=2011-12-30&timeZone=" + skipped;
      expect(await ok("!calendars/busy-times" + date)).toEqual([]);
      expect((await ok(path + date)).blocks).toEqual([]);
      const file = calendar("DTSTART;VALUE=DATE:20270905", "RRULE:FREQ=DAILY;COUNT=1");
      const snap = readSnapshot(file, zone, Date.parse(first));
      expect(snap.intervals).toEqual([
        { start: "2027-09-05T04:00:00.000Z", end: "2027-09-06T03:00:00.000Z" },
      ]);
      await post("!calendars/ics-feed/save", { name: "Full day", timeZone: zone, ical: file });
      const q = "?dateFrom=2027-09-05&dateTo=2027-09-05&timeZone=" + zone;
      expect((await ok("!calendars/busy-times" + q))[0]).toMatchObject(snap.intervals[0]);
      expect((await ok(path + q)).blocks[0]).toMatchObject(snap.intervals[0]);
    });
    it("makes room for late short events without stacking their buttons on top of each other", () => {
      const col = calendarAxis(["2027-01-04"], "UTC").columns[0];
      const rows = positions(
        [
          { uid: "early", start: "2027-01-04T23:12:00Z", end: "2027-01-04T23:50:00Z" },
          { uid: "late", start: "2027-01-04T23:59:00Z", end: "2027-01-05T00:00:00Z" },
        ],
        col,
      );
      expect(rows[1].top).toBeLessThan(rows[0].end);
      expect(rows.map((row) => row.lane)).toEqual([0, 1]);
    });
    it("renders partial minutes and clips a block across midnight", () => {
      const col = calendarAxis(["2027-01-04"], "UTC").columns[0];
      const rows = positions(
        [
          { uid: "one", start: "2027-01-03T22:00:00Z", end: "2027-01-04T00:00:02Z" },
          { uid: "two", start: "2027-01-04T11:23:58Z", end: "2027-01-04T12:30:08Z" },
          { uid: "three", start: "2027-01-04T23:59:55Z", end: "2027-01-05T00:00:15Z" },
        ],
        col,
      );
      expect(rows.map((v) => [v.start, v.end])).toEqual([
        [0, 1],
        [683, 751],
        [1439, 1440],
      ]);
    });
  });
}
