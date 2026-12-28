import { describe, it, expect } from "vitest";
export default function insightsCases({
  post,
  call,
  ok,
  booking,
  person,
  event,
  first,
  next,
  makeInvite,
  setNow,
}) {
  const path = "!insights/booking-limits/usage";
  const date = "2027-01-04";
  const report = (fields = {}) => post(path, { scope: "user", date, ...fields });
  async function setup() {
    const scheduleId = (await ok("!schedules/default")).id;
    const host = await post("!hosts", {
      name: "Jordan",
      scheduleId,
      bookingLimitsCount: { day: 3, week: 5 },
    });
    const team = await post("!organizations/local/teams", {
      name: "Voice",
      hostIds: [host.id],
      weekStart: "Monday",
      timeZone: "Asia/Tokyo",
      bookingLimits: { day: 3 },
    });
    const links = "!teams/" + team.id + "/event-types";
    const link = await post(links, {
      ...event,
      schedulingType: "roundRobin",
      assignAllTeamMembers: true,
      bookingLimitsCount: { month: 10 },
    });
    return { host, team, link };
  }
  describe("booking insights", () => {
    const endpoint = "!insights/bookings/";
    const range = (startDate = "2027-01-02", endDate = startDate, id = "createdAt") => ({
      id,
      value: { type: "dr", data: { startDate, endDate, preset: "custom" } },
    });
    const query = (metric, filters = [range()], params = {}) =>
      post(endpoint + metric, {
        scope: "user",
        timeZone: "UTC",
        columnFilters: filters,
        ...params,
      });
    it("returns aggregate activity and names only for the selected metric on a single page", async () => {
      const base = "!workspace/insights";
      const index = "!workspace?view=insights";
      const period = { startDate: date, endDate: date, timeZone: "UTC", dimension: "startTime" };
      const load = (extra = {}) => post(base, { ...period, ...extra });
      const ids = [];
      for (let i = 0; i < 27; i++) {
        const start = new Date(Date.parse(date + "T00:05:00Z") + 1800000 * i).toISOString();
        const invite = await makeInvite({ options: [start], description: "Sensitive description" });
        const b = await post("bookings", {
          ...booking(invite.id, start),
          notes: "Guest words",
          attendee: { ...person, name: "Guest " + i },
        });
        ids.push(b);
      }
      await post("!bookings/" + ids[5].uid + "/cancel", {});
      const rev = await ok("!workspace/revision");
      const menu = await ok(index);
      expect(menu).toMatchObject({ view: "insights", linkCount: 27 });
      expect((await call(index.slice(1))).status).toBe(401);
      const result = await load();
      expect(result).toMatchObject({
        view: "report",
        kpi: { scheduled: { count: 26 }, created: { count: 27 }, cancelled: { count: 1 } },
        series: [{ average: 30, minutes: 780 }],
      });
      const full = JSON.stringify([result, menu]);
      for (const word of [
        "Guest 2",
        "Sensitive description",
        "guest@example.test",
        "Guest words",
        ids[0].uid,
        ids[0].receiptId,
        "history",
      ])
        expect(full).not.toContain(word);
      const inclusive = await load({ detail: { metric: "created" } });
      expect(inclusive.meetings).toHaveLength(25);
      const tail = await load({ detail: { metric: "created", page: 99 } });
      expect(tail).toMatchObject({ page: 2, total: 27, view: "meetings" });
      expect(tail.meetings).toEqual(
        ids.slice(-2).map((b) => ({
          uid: b.uid,
          title: b.title,
          start: b.start,
          end: b.end,
          name: b.attendee.name,
        })),
      );
      const cancelled = await load({ detail: { metric: "cancelled" } });
      expect(cancelled.meetings.map((row) => row.uid)).toEqual([ids[5].uid]);
      expect((await load({ eventTypeId: ids[5].eventTypeId })).kpi.scheduled.count).toBe(0);
      expect((await load({ timeZone: "America/New_York" })).kpi.created.count).toBe(17);
      expect((await load({ dimension: "updatedAt" })).kpi.created.count).toBe(0);
      expect(await ok("!workspace/revision")).toBe(rev);
      expect((await call(base.slice(1), "POST", period)).status).toBe(401);
      for (const bad of [
        { endDate: "2026-01-01" },
        { endDate: "2028-02-02" },
        { detail: { metric: "answers" } },
        { scope: "team" },
        { selectedTeamId: crypto.randomUUID() },
        { detail: { metric: "created", page: 0 } },
      ])
        expect((await call(base, "POST", { ...period, ...bad })).status).toBe(422);
    });
    it("compares prior periods by local day and distinguishes members, events, and registration dates", async () => {
      const { team, link, host } = await setup();
      const e = await post("!event-types", event);
      expect((await ok("public/anveio/design-review")).id).toBe(e.id);
      expect((await ok("public/" + team.slug + "/design-review")).id).toBe(link.id);
      expect((await call("!event-types", "POST", event)).status).toBe(409);
      await post("bookings", booking(e.id));
      setNow("2027-01-02T00:30:00Z");
      await post("bookings", booking(link.id));
      const a = await post("bookings", booking(e.id, next));
      const b = await post("bookings", booking(e.id, "2027-01-06T16:00:00Z"));
      await post("!bookings/" + a.uid + "/cancel", {});
      await post("!bookings/" + b.uid + "/reschedule", { start: "2027-01-07T16:00:00Z" });
      const kpi = await query("kpi-stats");
      const summaryRange = {
        startDate: "2027-01-02",
        endDate: "2027-01-02",
        dimension: "createdAt",
        timeZone: "UTC",
      };
      const totals = await post("!workspace/insights", summaryRange);
      expect(totals.kpi).toEqual(kpi);
      const group = await post("!workspace/insights", {
        ...summaryRange,
        scope: "team",
        selectedTeamId: team.id,
        hostId: host.id,
      });
      expect(group.kpi.created.count).toBe(1);
      expect(kpi.created).toEqual({ count: 2, previous: 1, deltaPrevious: 100 });
      expect(kpi.previousRange).toEqual({ startDate: "2027-01-01", endDate: "2027-01-01" });
      expect(kpi.scheduled.count).toBe(1);
      expect(kpi.cancelled.count).toBe(1);
      expect(kpi.rescheduled.count).toBe(1);
      expect(kpi.completed.count).toBe(0);
      expect((await query("kpi-stats", undefined, { scope: "org" })).created.count).toBe(3);
      expect((await query("kpi-stats", undefined, { timeZone: "America/Los_Angeles" })).empty).toBe(
        true,
      );
      expect(
        (await query("members", undefined, { scope: "team", selectedTeamId: team.id }))
          .mostBookings,
      ).toEqual([{ userId: host.id, user: { id: host.id, name: "Jordan" }, count: 1 }]);
      const dates = range("2027-01-04", "2027-01-07", "startTime");
      const trends = await query("event-trends", [dates]);
      expect(trends.map((r) => r.Created)).toEqual([1, 1, 0, 1]);
      expect((await query("average-duration", [dates])).map((r) => r.Average)).toEqual([
        30, 0, 0, 30,
      ]);
      expect(
        (
          await query("kpi-stats", [
            dates,
            { id: "status", value: { type: "ms", data: ["cancelled"] } },
          ])
        ).created.count,
      ).toBe(1);
      expect(
        (
          await query("kpi-stats", [
            dates,
            { id: "eventTypeId", value: { type: "ms", data: [link.id] } },
          ])
        ).empty,
      ).toBe(true);
      for (const params of [
        { scope: "team" },
        { selectedTeamId: team.id },
        { columnFilters: [range("2025-01-01", "2027-03-01")] },
        { columnFilters: [range(), range()] },
        { columnFilters: [{ id: "arbitrary", value: { type: "t", data: "test" } }] },
      ])
        expect(
          (
            await call(endpoint + "kpi-stats", "POST", {
              scope: "user",
              timeZone: "UTC",
              ...params,
            })
          ).status,
        ).toBe(422);
    });
    it("updates attendance per person after start, preserves private data, and rolls back malformed changes", async () => {
      const e = await post("!event-types", event);
      const b = await post("bookings", { ...booking(e.id), guests: ["guest2@example.test"] });
      const url = "!bookings/" + b.uid + "/mark-absent";
      const change = { host: true, attendees: [{ email: "guest2@example.test", absent: true }] };
      expect((await call(url, "POST", change)).status).toBe(409);
      setNow(first);
      await post(url, change);
      expect((await ok("!bookings/" + b.uid + "/attendees/1")).absent).toBe(true);
      const headers = { "x-anveio-booking": b.receiptId };
      const receipt = await ok("guest", "GET", undefined, headers);
      expect(receipt).not.toHaveProperty("absentGuests");
      expect(receipt).not.toHaveProperty("hostAbsent");
      expect(
        (
          await call(url, "POST", {
            host: false,
            attendees: [{ email: "unknown@example.test", absent: true }],
          })
        ).status,
      ).toBe(422);
      expect((await ok("!bookings/" + b.uid)).hostAbsent).toBe(true);
      setNow(next);
      const filters = [range(date, date, "startTime")];
      expect((await query("event-trends", filters))[0]).toMatchObject({
        "No-Show (Host)": 1,
        "No-Show (Guest)": 1,
        Completed: 0,
      });
      await post(url, { host: false });
      expect((await query("kpi-stats", filters)).completed.count).toBe(1);
      await post(url, { attendees: [{ email: person.email, absent: true }] });
      expect((await query("kpi-stats", filters)).completed.count).toBe(0);
    });
    it("propagates a host absence across confirmed seats, while preserving the individual guest choice", async () => {
      const e = await post("!event-types", { ...event, seats: { seatsPerTimeSlot: 3 } });
      const a = await post("bookings", booking(e.id));
      const b = await post("bookings", {
        ...booking(e.id),
        attendee: { ...person, email: "second@example.test" },
      });
      setNow(next);
      await post("!bookings/" + a.uid + "/mark-absent", {
        host: true,
        attendees: [{ email: person.email, absent: true }],
      });
      expect(await ok("!bookings/" + b.uid)).toMatchObject({ absent: false, hostAbsent: true });
    });
  });
  describe("limit usage", () => {
    it("uses inclusive host and event days, per-link duration, calendar month and year boundaries", async () => {
      await ok("!me", "PATCH", {
        timeZone: "America/Los_Angeles",
        weekStart: "Monday",
        bookingLimitsCount: { day: 2, week: 3, month: 4, year: 20 },
      });
      const slot = "2027-01-05T02:00:00Z";
      const e = await makeInvite({
        options: [slot],
        timeZone: "Asia/Tokyo",
        bookingLimitsCount: { day: 1 },
        bookingLimitsDuration: { day: 60 },
      });
      await post("bookings", booking(e.id, slot));
      const today = await report({ eventTypeId: e.id });
      expect(today.users[0].user).toMatchObject({
        perDay: { limit: 2, used: 1, remaining: 1, periodStart: date, periodEnd: date },
        perWeek: { periodStart: date, periodEnd: "2027-01-10", used: 1 },
        perMonth: { used: 1, periodStart: "2027-01-01", periodEnd: "2027-01-31" },
        perYear: { used: 1, periodStart: "2027-01-01", periodEnd: "2027-12-31" },
      });
      expect(today.eventType.perDay.used).toBe(0);
      const tomorrow = await report({ eventTypeId: e.id, date: "2027-01-05" });
      expect(tomorrow.eventType.duration.perDay).toMatchObject({ used: 30, remaining: 30 });
      expect(tomorrow.users[0].binding).toMatchObject({
        layer: "eventType",
        limitKey: "perDay",
        remaining: 0,
      });
      expect((await report({ date: "2028-02-28" })).users[0].user.perMonth.periodEnd).toBe(
        "2028-02-29",
      );
      expect((await post(path, { scope: "user" })).date).toBeNull();
      expect((await call(path.slice(1), "POST", { scope: "user" })).status).toBe(401);
    });
    it("counts an approval or group of seats only once, tracks pending, and releases capacity", async () => {
      const e = await post("!event-types", {
        ...event,
        bookingLimitsCount: { day: 1 },
        seats: { seatsPerTimeSlot: 4 },
        confirmationPolicy: { type: "always" },
      });
      const a = await post("bookings", booking(e.id));
      const b = await post("bookings", {
        ...booking(e.id),
        attendee: { ...person, email: "guest2@example.test" },
      });
      const current = async () => (await report({ eventTypeId: e.id })).eventType.perDay;
      expect(await current()).toMatchObject({ used: 1, pending: 1, remaining: 0 });
      await post("!bookings/" + a.sessionUid + "/seats/confirm", { seatUids: [a.seatUid] });
      expect(await current()).toMatchObject({ used: 1, pending: 0 });
      await post("!bookings/" + b.uid + "/cancel", {});
      expect(await current()).toMatchObject({ used: 1, pending: 0 });
      await post("!bookings/" + a.uid + "/cancel", {});
      expect(await current()).toMatchObject({ used: 0, pending: 0, remaining: 1 });
    });
    it("isolates personal, host, team and pool caps, rejects foreign IDs and uses the shared enforcement rules", async () => {
      const { host, team, link } = await setup();
      await ok("!me", "PATCH", { timeZone: "America/Los_Angeles", bookingLimitsCount: { day: 1 } });
      const pe = await post("!event-types", { ...event, slug: "one" });
      await post("bookings", booking(pe.id));
      const pool = await post("!teams/" + team.id + "/booking-limit-pools", {
        name: "Calls",
        mode: "SHARED",
        eventTypeIds: [link.id],
        perDay: 1,
      });
      expect((await post("bookings", booking(link.id))).hostNames).toEqual(["Jordan"]);
      expect(
        (await call("bookings", "POST", booking(link.id, "2027-01-04T17:00:00Z"))).status,
      ).toBe(409);
      const target = { scope: "team", selectedTeamId: team.id, eventTypeId: link.id };
      const t = await report(target);
      expect(t.team.perDay).toMatchObject({ used: 0 });
      expect(t.eventType.perMonth.used).toBe(1);
      expect(t.users[0]).toMatchObject({
        userUuid: host.id,
        user: { perDay: { limit: 3, used: 1 } },
        pool: { id: pool.id, perDay: { limit: 1, used: 0 } },
      });
      const t2 = await report({ ...target, date: "2027-01-05" });
      expect(t2.team.perDay.used).toBe(1);
      expect(t2.users[0].pool.perDay.remaining).toBe(0);
      expect((await report()).users[0].user.perDay.used).toBe(1);
      expect((await report({ ...target, offset: 1 })).users).toHaveLength(0);
      expect(
        (await report({ scope: "org", eventTypeId: link.id, userUuids: [host.id] })).users,
      ).toHaveLength(1);
      for (const bad of [
        { ...target, userUuids: ["owner"] },
        { scope: "team" },
        { scope: "org" },
        { ...target, eventTypeId: pe.id },
        { scope: "user", limit: 101 },
        { scope: "user", eventTypeId: link.id },
      ])
        expect((await call(path, "POST", bad)).status).toBe(422);
    });
  });
}
