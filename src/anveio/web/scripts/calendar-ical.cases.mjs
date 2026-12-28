import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { readSnapshot } from "../src/calendar/importCalendar";
const now = Date.parse("2027-01-01T00:00:00Z");
const pacific = "America/Los_Angeles";
const file = (...fields) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:example",
    ...fields,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
const read = (...fields) => readSnapshot(file(...fields), pacific, now);
const makeArray = (result) => result.intervals.map((r) => [r.start, r.end]);
export default function icalCases({ ok, post, call, first, makeInvite, event, booking }) {
  describe("coverage of selected imported calendars", () => {
    const endpoint = "!calendars/ics-feed/save";
    const snapshot = (through, intervals = []) => ({
      name: "Household",
      timeZone: "America/Los_Angeles",
      snapshot: { through, intervals, considered: 1, ignored: 0 },
    });
    const check = async (start, after = 0) =>
      (
        await ok(
          "!invites/availability?lengthInMinutes=30&afterEventBuffer=" + after + "&start=" + start,
        )
      )[0];
    it("stops at the exclusive local midnight even for a buffer, without blocking other schedules", async () => {
      const c = await post(endpoint, snapshot("2027-01-03"));
      const edge = "2027-01-04T07:30:00Z";
      expect((await check(edge)).available).toBe(true);
      expect((await check(edge, 1)).restrictions).toEqual(["COVERAGE"]);
      expect((await check("2027-01-04T07:31:00Z")).restrictions).toEqual(["COVERAGE"]);
      expect((await call("!invites", "POST", { ...event, options: [first] })).status).toBe(409);
      const link = await post("!event-types", event);
      const slots = "slots?eventTypeId=" + link.id + "&start=2027-01-04&end=2027-01-04";
      expect(Object.values(await ok(slots)).flat()).toHaveLength(0);
      expect((await call("bookings", "POST", booking(link.id))).status).toBe(409);
      const other = await post("!schedules", { name: "Private appointments", timeZone: "UTC" });
      await ok("!calendars/" + c.id, "PATCH", { scheduleId: other.id });
      expect(Object.values(await ok(slots)).flat().length).toBeGreaterThan(0);
      expect((await check(first)).available).toBe(true);
      expect(
        (await call("!invites", "POST", { ...event, options: [first], scheduleId: other.id }))
          .status,
      ).toBe(409);
      await ok("!selected-calendars?externalId=" + c.id + "&integration=ics-feed", "DELETE");
      expect((await makeInvite({ scheduleId: other.id })).options).toContain(first);
    });
    it("honors a shortened horizon during a guest hold and allows booking after refresh", async () => {
      const e = await makeInvite();
      const hold = await post("slots/reservations", { slotStart: first, eventTypeId: e.id });
      const body = { ...booking(e.id), reservationUid: hold.uid };
      const c = await post(endpoint, snapshot("2027-01-03"));
      const blocked = await call("bookings", "POST", body);
      expect(blocked.status).toBe(409);
      expect(await blocked.text()).not.toMatch(/Household|COVERAGE/);
      expect((await ok("!invites/" + e.id)).consumed).toBe(false);
      await post(endpoint, { ...snapshot("2027-01-05"), externalId: c.id });
      expect((await post("bookings", body)).status).toBe("accepted");
    });
    it("rechecks a pending meeting against changed calendars, blocks, time off and buffers", async () => {
      const e = await makeInvite({ confirmationPolicy: { type: "always" }, afterEventBuffer: 15 });
      const b = await post("bookings", booking(e.id));
      const confirm = "!bookings/" + b.uid + "/confirm";
      const c = await post(endpoint, snapshot("2027-01-03"));
      const expectPending = async () => {
        expect((await call(confirm, "POST", {})).status).toBe(409);
        expect((await ok("!bookings/" + b.uid)).status).toBe("pending");
      };
      await expectPending();
      const edge = { start: "2027-01-04T16:44:00Z", end: "2027-01-04T17:15:00Z" };
      await post(endpoint, { ...snapshot(null, [edge]), externalId: c.id });
      await expectPending();
      await ok("!selected-calendars?externalId=" + c.id + "&integration=ics-feed", "DELETE");
      const blocked = await post("!busy", edge);
      await expectPending();
      await ok("!busy/" + blocked.id, "DELETE");
      const away = await post("!me/ooo", {
        start: "2027-01-04",
        end: "2027-01-04",
        reason: "Vacation",
      });
      await expectPending();
      await ok("!me/ooo/" + away.id, "DELETE");
      expect((await post(confirm, {})).status).toBe("accepted");
    });
  });

  const cases = process.env.CALENDAR_IMPORT_CASES;
  if (cases)
    it("cross-checks synthetic iCalendar periods with Python zoneinfo", () => {
      const lines = readFileSync(cases, "utf8").trim().split("\n");
      const distinct = new Set();
      const failures = {};
      const samples = {};
      let periods = 0;
      for (const line of lines) {
        const [zone, key, fields, expected] = JSON.parse(line);
        const label = zone + " " + key;
        if (distinct.has(label)) throw Error("Repeated example " + label);
        distinct.add(label);
        let actual;
        try {
          actual = makeArray(readSnapshot(file(...fields), zone, now));
        } catch (err) {
          actual = err.message;
        }
        periods += expected.length;
        if (JSON.stringify(actual) === JSON.stringify(expected)) continue;
        const reason = key.startsWith("RRULE") ? "monthly" : key.split("-").at(-1);
        failures[reason] = (failures[reason] ?? 0) + 1;
        samples[reason] ??= {
          label,
          expected: expected.slice(0, 2),
          actual: typeof actual === "string" ? actual : actual.slice(0, 2),
        };
      }
      console.log(
        "iCalendar imports",
        distinct.size,
        "intervals",
        periods,
        JSON.stringify(failures),
      );
      expect(distinct.size).toBeGreaterThanOrEqual(2000);
      expect(failures, JSON.stringify(samples)).toEqual({});
    });
  describe("calendar import date and duration semantics", () => {
    it("uses the pre-gap offset for literal times, the first repeated time, and skips gaps in generated dates", () => {
      const day = "DTSTART;TZID=America/Los_Angeles:";
      expect(read(day + "20270314T021500", "DURATION:PT20M").intervals[0].start).toBe(
        "2027-03-14T10:15:00.000Z",
      );
      expect(read(day + "20271107T011500", "DURATION:PT20M").intervals[0].start).toBe(
        "2027-11-07T08:15:00.000Z",
      );
      const rows = read(day + "20270313T021500", "DURATION:PT20M", "RRULE:FREQ=DAILY;COUNT=3");
      expect(rows.through).toBeNull();
      expect(rows.intervals.map((r) => r.start)).toEqual([
        "2027-03-13T10:15:00.000Z",
        "2027-03-15T09:15:00.000Z",
        "2027-03-16T09:15:00.000Z",
      ]);
    });
    it("uses a timed DTEND as the exact elapsed duration for subsequent instances", () => {
      const rows = read(
        "DTSTART;TZID=America/Los_Angeles:20270313T220000",
        "DTEND;TZID=America/Los_Angeles:20270314T050000",
        "RRULE:FREQ=WEEKLY;COUNT=2",
      );
      expect(makeArray(rows)).toEqual([
        ["2027-03-14T06:00:00.000Z", "2027-03-14T12:00:00.000Z"],
        ["2027-03-21T05:00:00.000Z", "2027-03-21T11:00:00.000Z"],
      ]);
    });
    it("selects positive and negative positions per period before clipping inclusive UNTIL", () => {
      const rule = "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;UNTIL=20270313T180000Z";
      const work = read("DTSTART:20270101T160000Z", "DURATION:PT15M", rule);
      expect(work.intervals.map((r) => r.start.slice(0, 10))).toEqual([
        "2027-01-01",
        "2027-01-29",
        "2027-02-01",
        "2027-02-26",
        "2027-03-01",
      ]);
      const weekly = read(
        "DTSTART:20270108T100000Z",
        "DURATION:PT15M",
        "RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=MO,WE,FR;BYSETPOS=-1;INTERVAL=2;COUNT=3",
      );
      expect(weekly.intervals.map((r) => r.start.slice(0, 10))).toEqual([
        "2027-01-08",
        "2027-01-22",
        "2027-02-05",
      ]);
      const yearly = read(
        "DTSTART:20270104T100000Z",
        "DURATION:PT15M",
        "RRULE:FREQ=YEARLY;BYDAY=MO;BYSETPOS=1;COUNT=2",
      );
      expect(yearly.intervals.map((r) => r.start.slice(0, 10))).toEqual([
        "2027-01-04",
        "2028-01-03",
      ]);
    });
    it("preserves variable periods, counts exceptions and excludes dates from either set", () => {
      const series = read(
        "DTSTART:20270104T120000Z",
        "DURATION:PT60M",
        "RRULE:FREQ=DAILY;COUNT=2",
        "RDATE;VALUE=PERIOD:20270105T120000Z/PT15M,20270106T120000Z/20270106T133000Z,20270107T120000Z/PT30M",
        "EXDATE:20270107T120000Z",
      );
      expect(series.intervals.map((r) => r.end)).toEqual([
        "2027-01-04T13:00:00.000Z",
        "2027-01-05T12:15:00.000Z",
        "2027-01-06T13:30:00.000Z",
      ]);
    });
    it("ends all-day repeats at local midnight and limits only incomplete recurrence sets", () => {
      const spring = read(
        "DTSTART;VALUE=DATE:20270314",
        "DURATION:P1D",
        "RRULE:FREQ=DAILY;UNTIL=20270314",
      );
      expect(spring.through).toBeNull();
      expect(spring.intervals[0].end).toBe("2027-03-15T07:00:00.000Z");
      const autumn = read(
        "DTSTART;VALUE=DATE:20271107",
        "DURATION:P1D",
        "RRULE:FREQ=DAILY;UNTIL=20271107",
      );
      expect(autumn.intervals[0].end).toBe("2027-11-08T08:00:00.000Z");
      const recurring = file(
        "DTSTART;TZID=Pacific/Kiritimati:20270102T010000",
        "DURATION:PT20M",
        "RRULE:FREQ=DAILY",
      );
      const through = readSnapshot(recurring, "Pacific/Honolulu", now);
      expect(through.through).toBe("2028-02-04");
      expect(through.intervals.at(-1).start).toBe("2028-02-04T11:00:00.000Z");
    });
    it("rejects unsupported duration and rule combinations without silently dropping periods", () => {
      for (const end of ["PT", "P1DT", "P0D", "-P5D", "P367D", "PT10H7S"])
        expect(() => read("DTSTART:20270101T160000Z", "DURATION:" + end)).toThrow(/duration/);
      expect(() => read("DTSTART;VALUE=DATE:20270101", "DURATION:PT24H")).toThrow(/whole/);
      for (const rule of [
        "FREQ=MONTHLY;BYSETPOS=-1",
        "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=0",
        "FREQ=MONTHLY;BYDAY=TU;BYSETPOS=367",
        "FREQ=WEEKLY;BYMONTHDAY=12",
        "FREQ=DAILY;UNTIL=20270301",
      ])
        expect(() => read("DTSTART:20270101T090000Z", "DURATION:PT15M", "RRULE:" + rule)).toThrow();
    });
    it("distinguishes a local day and 24 elapsed hours", () => {
      const start = "DTSTART;TZID=America/Los_Angeles:20270313T180017";
      expect(read(start, "DURATION:P1D").intervals[0].end).toBe("2027-03-15T01:00:17.000Z");
      expect(read(start, "DURATION:PT24H").intervals[0].end).toBe("2027-03-15T02:00:17.000Z");
    });
  });
}
