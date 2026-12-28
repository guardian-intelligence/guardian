import { describe, it, expect } from "vitest";
import { readSnapshot } from "../src/calendar/importCalendar";
const cal = (...lines) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
const item = (id, ...lines) => ["BEGIN:VEVENT", "UID:" + id, ...lines, "END:VEVENT"].join("\r\n");
const now = Date.parse("2027-01-01T00:00:00Z");
const raw = cal(
  item(
    "private",
    "DTSTART:20270104T160000Z",
    "DURATION:PT30M",
    "SUMMARY:Sensitive name",
    "DESCRIPTION:Some notes",
    "ATTENDEE:mailto:private@example.test",
    "URL:https://example.test/room",
  ),
);
const read = (...events) => readSnapshot(cal(...events), "America/Los_Angeles", now);
export default function connectionsCases({ ok, call, post, event, first, next, booking, request }) {
  const path = "!calendars/ics-feed/save";
  const source = { name: "Work", ical: raw, timeZone: "America/Los_Angeles" };
  const range = "?dateFrom=2027-01-04&dateTo=2027-01-05";
  describe("iCalendar import and connected busy time", () => {
    it("handles the DST shift, exclusions, extra dates, replacements and cancelled exceptions without retaining details", () => {
      const result = read(
        item(
          "series",
          "DTSTART;TZID=America/Los_Angeles:20270305T090000",
          "DTEND;TZID=America/Los_Angeles:20270305T100000",
          "RRULE:FREQ=WEEKLY;BYDAY=FR;COUNT=5",
          "EXDATE;TZID=America/Los_Angeles:20270312T090000",
          "RDATE;TZID=America/Los_Angeles:20270403T090000",
        ),
        item(
          "series",
          "RECURRENCE-ID;TZID=America/Los_Angeles:20270319T090000",
          "DTSTART:20270319T180000Z",
          "DURATION:PT1H",
        ),
        item(
          "series",
          "RECURRENCE-ID;TZID=America/Los_Angeles:20270326T090000",
          "STATUS:CANCELLED",
        ),
        item("free", "DTSTART:20270312T180000Z", "TRANSP:TRANSPARENT", "DURATION:PT2H"),
      );
      expect(result.intervals.map((x) => x.start)).toEqual([
        "2027-03-05T17:00:00.000Z",
        "2027-03-19T18:00:00.000Z",
        "2027-04-02T16:00:00.000Z",
        "2027-04-03T16:00:00.000Z",
      ]);
      expect(result.ignored).toBe(2);
      expect(JSON.stringify(readSnapshot(raw, "UTC", now))).not.toMatch(
        /private|Sensitive|example|notes/,
      );
    });
    it("uses local midnight on a 23-hour day, merges ranges and ignores explicit free periods", () => {
      const snapshot = read(
        item("date", "DTSTART;VALUE=DATE:20270314", "DTEND;VALUE=DATE:20270315"),
        "BEGIN:VFREEBUSY",
        "FREEBUSY:20270315T110000Z/PT1H,20270315T113000Z/20270315T140000Z",
        "FREEBUSY;FBTYPE=FREE:20270315T150000Z/PT12H",
        "END:VFREEBUSY",
      );
      expect(snapshot.intervals).toEqual([
        { start: "2027-03-14T08:00:00.000Z", end: "2027-03-15T07:00:00.000Z" },
        { start: "2027-03-15T11:00:00.000Z", end: "2027-03-15T14:00:00.000Z" },
      ]);
      const ends = read(
        item(
          "month",
          "DTSTART:20270129T080000Z",
          "DURATION:PT15M",
          "RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3",
        ),
      );
      expect(ends.intervals.map((x) => x.start.slice(0, 10))).toEqual([
        "2027-01-29",
        "2027-02-26",
        "2027-03-26",
      ]);
      expect(() =>
        read(
          item(
            "dense",
            "DTSTART:20270101T070000Z",
            "DURATION:PT5M",
            "RRULE:FREQ=SECONDLY;COUNT=999999",
          ),
        ),
      ).toThrow(/repeat/);
    });
    it("limits imported calendars to busy checks, with opt-out, refresh, and no external subscriptions", async () => {
      expect((await call(path.slice(1), "POST", source)).status).toBe(401);
      expect(
        (await call(path, "POST", { urls: ["https://example.test/archive.ics"] })).status,
      ).toBe(422);
      const feed = await post(path, source);
      expect(feed.count).toBe(1);
      expect(await ok("!calendars/ics-feed/check")).toMatchObject({
        connected: true,
        count: 1,
        remote: false,
      });
      expect(await ok("!calendars/anveio/check")).toMatchObject({
        connected: true,
        readOnly: false,
      });
      expect((await ok("!calendars")).connectedCalendars).toHaveLength(2);
      const busy = await ok("!calendars/busy-times" + range);
      expect(busy).toEqual([{ start: first, end: "2027-01-04T16:30:00.000Z", source: feed.id }]);
      expect((await call("!invites", "POST", request)).status).toBe(409);
      const e = await post("!event-types", event);
      expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
      const published = await post("!events", {
        title: "Talk",
        timeZone: "UTC",
        startTime: first,
        endTime: "2027-01-04T18:00:00Z",
      });
      expect((await call("!events/" + published.id + "/publish", "POST", {})).status).toBe(409);
      const ref = { integration: "ics-feed", externalId: feed.id };
      expect((await call("!destination-calendars", "PUT", ref)).status).toBe(409);
      await ok("!selected-calendars?integration=ics-feed&externalId=" + feed.id, "DELETE");
      expect(await ok("!calendars/busy-times" + range)).toEqual([]);
      expect(await ok("!calendars/busy-times" + range + "&calendar=" + feed.id)).toHaveLength(1);
      await post("!selected-calendars", ref);
      expect(
        (await call(path, "POST", { ...source, externalId: feed.id, ical: "bad data" })).status,
      ).toBe(422);
      expect((await ok("!calendars/busy-times" + range))[0].start).toBe(first);
      await post(path, {
        ...source,
        externalId: feed.id,
        ical: raw.replace("20270104", "20270105"),
      });
      expect((await ok("!calendars/busy-times" + range))[0].start).toBe(next);
      const clear = {
        externalId: feed.id,
        ical: raw.replace("SUMMARY:", "TRANSP:TRANSPARENT\r\nSUMMARY:"),
      };
      expect((await call(path, "POST", clear)).status).toBe(409);
      expect((await ok("!calendars/busy-times" + range))[0].start).toBe(next);
      expect((await post(path, { ...clear, allowEmpty: true })).count).toBe(0);
      await post("!calendars/ics-feed/disconnect", { id: feed.id });
      expect(await ok("!calendars/busy-times" + range)).toEqual([]);
    });
    it("keeps destinations stable, applies booking rules to unified edits and downloads a sanitized calendar", async () => {
      const c = await post("!calendars", { name: "Appointments", timeZone: "UTC" });
      const base = "!calendars/" + c.id;
      await ok("!destination-calendars", "PUT", { integration: "anveio", externalId: c.id });
      const e = await post("!event-types", event);
      const b = await post("bookings", booking(e.id));
      await post("!bookings/" + b.uid + "/note", { note: "Secret note" });
      const x = await post(base + "/events", {
        title: "Hold",
        start: next,
        end: "2027-01-05T16:30:00Z",
      });
      expect((await ok(base + "/event/" + x.id)).kind).toBe("local");
      const move = { start: { time: next }, end: { time: "2027-01-05T16:30:00Z" } };
      const edit = base + "/events/" + b.uid;
      expect((await call(edit, "PATCH", move)).status).toBe(409);
      await ok(base + "/events/" + x.id, "PATCH", { status: "cancelled" });
      expect((await ok(edit, "PATCH", move)).start.time).toBe(next);
      expect((await ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId })).start).toBe(
        next,
      );
      await ok("!destination-calendars", "PUT", { integration: "anveio", externalId: "anveio" });
      const bundle = await ok(base + "/export");
      expect(bundle.ical.match(/BEGIN:VEVENT/g)).toHaveLength(2);
      expect(bundle.ical).not.toContain(b.receiptId);
      expect(bundle.ical).not.toContain("Secret note");
      expect(readSnapshot(bundle.ical, "UTC", now).intervals[0].start).toBe(next);
      expect((await call("!calendars/anveio/disconnect", "POST", { id: c.id })).status).toBe(409);
    });
  });
}
