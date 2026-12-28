import { describe, it, expect } from "vitest";
export default function repeatsCases({
  call,
  ok,
  post,
  event,
  first,
  booking,
  makeInvite,
  advance,
}) {
  const series = { frequency: "weekly", occurrences: 3 };
  const second = "2027-01-11T16:00:00.000Z",
    third = "2027-01-18T16:00:00.000Z",
    other = "2027-01-12T14:00:00.000Z";
  const path = "slots/reservations";
  const link = (overrides = {}) =>
    post("!event-types", { ...event, recurrence: series, ...overrides });
  const take = (e, slotStart = first, recurrenceCount = 3) =>
    post(path, { eventTypeId: e.id, slotStart, recurrenceCount });
  const item = (r) => path + "/" + r.uid;
  const plan = (r) => item(r) + "/series";
  const proof = (r) => ({ "x-anveio-hold-version": String(r.holdVersion) });
  const modify = (r, body) => ok(plan(r), "PATCH", body, proof(r));
  const body = (e, h) => ({
    ...booking(e.id, h.start),
    reservationUid: h.uid,
    recurrenceCount: h.series.meetings.length,
    recurrenceStarts: h.series.meetings.map((v) => v.start),
  });
  describe("reviewed personal series", () => {
    it("pins only optimized starts that were already held, including when lengthening the series", async () => {
      const schedule = await post("!schedules", {
        name: "Studio",
        timeZone: "UTC",
        availability: [{ days: ["Monday"], startTime: "09:05", endTime: "12:00" }],
      });
      const e = await link({
        scheduleId: schedule.id,
        showOptimizedSlots: true,
        lengthInMinutes: 60,
      });
      const busy = await post("!busy", {
        start: "2027-01-04T11:59:00Z",
        end: "2027-01-04T12:00:00Z",
      });
      const start = "2027-01-04T09:15:00.000Z";
      const h = await take(e, start, 1);
      await ok("!busy/" + busy.id, "DELETE");
      const longer = await modify(h, { recurrenceCount: 2 });
      expect(longer.series.meetings.map((a) => a.held)).toEqual([true, false]);
      const again = await modify(longer, {});
      expect(again.series.meetings.map((a) => a.held)).toEqual([true, false]);
      const short = await modify(again, { recurrenceCount: 1 });
      await ok(item(short), "DELETE");
      await post("!busy", { start: "2027-01-04T11:59:00Z", end: "2027-01-04T12:00:00Z" });
      const plain = await post(path, { eventTypeId: e.id, slotStart: start });
      expect(
        (
          await call("bookings", "POST", {
            ...booking(e.id, start),
            reservationUid: plain.uid,
            recurrenceCount: 2,
          })
        ).status,
      ).toBe(409);
    });
    it("protects every available date, replaces just the conflict and confirms exactly once", async () => {
      const e = await link({ windowDays: 7 });
      await post("!busy", { title: "Private lunch", start: second, end: "2027-01-11T17:00:00Z" });
      const h = await take(e);
      expect(h.series.meetings.map((t) => [t.start, t.held])).toEqual([
        [first, true],
        [second, false],
        [third, true],
      ]);
      expect(JSON.stringify(h)).not.toContain("Private lunch");
      const shown = (await ok("!workspace")).occupied.filter((r) => r.expiresAt);
      expect(shown.map((row) => row.start)).toEqual([first, third]);
      const another = await post("!event-types", { ...event, title: "Another" });
      expect((await call("bookings", "POST", booking(another.id, third))).status).toBe(409);
      expect((await call("bookings", "POST", body(e, h))).status).toBe(409);
      expect(
        (await call("bookings", "POST", { ...booking(e.id), reservationUid: h.uid })).status,
      ).toBe(409);
      const pick = plan(h) + "?occurrence=2&date=2027-01-12";
      const choices = await ok(pick);
      expect(choices).toMatchObject({
        day: "2027-01-12",
        occurrence: 2,
        from: "2027-01-08",
        to: "2027-01-14",
      });
      expect(choices.times.map((t) => t.start)).toContain(other);
      expect((await call(plan(h) + "?occurrence=2&date=2027-01-15")).status).toBe(422);
      expect((await call(plan(h), "PATCH", { occurrence: 2, start: other })).status).toBe(412);
      advance(1);
      const done = await modify(h, { occurrence: 2, start: other });
      expect(done.expiresAt).toBe(h.expiresAt);
      expect(done.series.meetings[1]).toMatchObject({ changed: true, held: true, start: other });
      expect((await ok(item(h))).series).toEqual(done.series);
      expect((await call(pick, "GET", undefined, proof(h))).status).toBe(412);
      expect((await call(plan(h), "PATCH", { recurrenceCount: 1 }, proof(h))).status).toBe(412);
      expect((await call("bookings", "POST", booking(another.id, other))).status).toBe(409);
      expect((await call("bookings", "POST", body(e, h))).status).toBe(409);
      const key = { "idempotency-key": crypto.randomUUID() };
      const saved = await post("bookings", body(e, done), key);
      expect(saved.map((b) => b.start)).toEqual([first, other, third]);
      expect(new Set(saved.map((b) => b.seriesId)).size).toBe(1);
      expect((await post("bookings", body(e, done), key)).map((b) => b.uid)).toEqual(
        saved.map((b) => b.uid),
      );
      expect((await call(item(h))).status).toBe(404);
      expect(await ok("!bookings")).toHaveLength(3);
    });
    it("shrinks, restores, expires and releases all dates under a single deadline", async () => {
      const e = await link();
      const h = await take(e);
      const extra = await post("!event-types", { title: "Second link", lengthInMinutes: 15 });
      const clash = () => call("bookings", "POST", booking(extra.id, third));
      expect((await clash()).status).toBe(409);
      const smaller = await modify(h, { recurrenceCount: 2 });
      expect(smaller.series.meetings).toHaveLength(2);
      expect((await clash()).status).toBe(201);
      const restored = await modify(smaller, { recurrenceCount: 3 });
      expect(restored.series.meetings[2].held).toBe(false);
      const moved = await modify(restored, { occurrence: 2, start: other });
      await post("bookings", booking(extra.id, second));
      const reset = await modify(moved, { occurrence: 2, start: null });
      expect(reset.series.meetings[1]).toMatchObject({
        held: false,
        changed: false,
        start: second,
      });
      await post("bookings", booking(extra.id, other));
      await ok(item(reset), "DELETE", undefined, proof(reset));
      const newHold = await take(e);
      expect(newHold.uid).not.toBe(h.uid);
      advance(6);
      expect((await call(plan(newHold), "PATCH", {}, proof(newHold))).status).toBe(404);
      await post("bookings", booking(extra.id));
    });
    it("rechecks all dates on save, never accepts arbitrary dates and commits no partial booking", async () => {
      const e = await link();
      const h = await take(e);
      const request = body(e, h);
      expect(
        (await call("bookings", "POST", { ...request, reservationUid: undefined })).status,
      ).toBe(422);
      expect(
        (await call("bookings", "POST", { ...request, recurrenceStarts: [first, other, third] }))
          .status,
      ).toBe(409);
      for (const [payload, status] of [
        [{ occurrence: 1, start: other }, 422],
        [{ occurrence: 2, start: third }, 422],
        [{ occurrence: 2, start: "2027-01-12T14:04:00Z" }, 409],
        [{ recurrenceCount: 4 }, 422],
        [{ recurrenceCount: 0 }, 422],
        [{ occurrence: 4, start: null }, 422],
      ])
        expect((await call(plan(h), "PATCH", payload, proof(h))).status).toBe(status);
      expect((await ok(item(h))).holdVersion).toBe(1);
      await post("!busy", { start: third, end: "2027-01-18T17:00:00Z" });
      expect((await call("bookings", "POST", request)).status).toBe(409);
      expect(await ok("!bookings")).toEqual([]);
      const checked = await modify(h, {});
      expect(checked.series.meetings[2].held).toBe(false);
      const short = await modify(checked, { recurrenceCount: 1 });
      expect(await post("bookings", body(e, short))).toMatchObject({
        start: first,
        seriesId: null,
      });
    });
    it("keeps host wall time, exposes a missing hour for replacement and distinguishes the two fall slots", async () => {
      const schedule = await post("!schedules", {
        name: "Sunday",
        timeZone: "America/New_York",
        availability: [{ days: ["Sunday"], startTime: "00:00", endTime: "06:00" }],
      });
      const e = await link({ scheduleId: schedule.id, windowDays: 360 });
      const spring = await take(e, "2027-03-07T07:30:00Z");
      expect(spring.series.meetings.map((m) => m.start)).toEqual([
        "2027-03-07T07:30:00.000Z",
        null,
        "2027-03-21T06:30:00.000Z",
      ]);
      const fix = await modify(spring, { occurrence: 2, start: "2027-03-14T07:00:00Z" });
      expect((await post("bookings", body(e, fix)))[1].start).toBe("2027-03-14T07:00:00.000Z");
      const fall = await take(e, "2027-10-31T05:30:00Z");
      const fold = await ok(plan(fall) + "?occurrence=2");
      expect(fold.times.map((t) => t.start)).toEqual(
        expect.arrayContaining(["2027-11-07T05:30:00.000Z", "2027-11-07T06:30:00.000Z"]),
      );
      const selected = await modify(fall, { occurrence: 2, start: "2027-11-07T06:30:00Z" });
      expect((await post("bookings", body(e, selected)))[1].start).toBe("2027-11-07T06:30:00.000Z");
    });
    it("requires every receipt for a series export and keeps the order of the supplied dates", async () => {
      const e = await link({ tags: ["Internal remarks"] });
      const held = await take(e);
      const agenda = await ok("!calendars/agenda?dateFrom=2027-01-04&dateTo=2027-01-19");
      expect(agenda.blocks.filter((t) => t.kind === "hold").length).toBe(3);
      expect(JSON.stringify(agenda)).not.toContain(held.uid);
      const [a, b, c] = await post("bookings", body(e, held));
      const unrelated = await post("bookings", {
        ...booking(e.id, "2027-01-05T13:00:00Z"),
        recurrenceCount: 1,
      });
      const tokens = (...items) => ({
        "x-anveio-booking": items.map((t) => t.receiptId).join(","),
      });
      const status = async (...items) =>
        (await call("guest/series", "GET", undefined, tokens(...items))).status;
      expect(await status(a, a)).toBe(422);
      expect(await status(a)).toBe(422);
      expect(await status(a, unrelated)).toBe(404);
      expect(await status(a, { receiptId: c.uid })).toBe(404);
      await post("!bookings/" + b.uid + "/cancel", {});
      const list = await ok("guest/series", "GET", undefined, tokens(c, b, a));
      expect(list.map((r) => r.start)).toEqual([third, second, first]);
      expect(list[1].status).toBe("cancelled");
      for (const word of ["Internal remarks", a.receiptId, b.receiptId, a.attendee.email])
        expect(JSON.stringify(list)).not.toContain(word);
    });
    it("keeps private aliases opaque and preserves the hold attempt authorization on a replay", async () => {
      const e = await link();
      const l = await post("!event-types/" + e.id + "/private-links", {});
      const req = {
        slotStart: first,
        recurrenceCount: 3,
        privateLinkId: l.id,
        reservationDuration: 10,
      };
      const key = { "idempotency-key": crypto.randomUUID() };
      const hold = await post("!" + path, req, key);
      expect((await call(path, "POST", req, key)).status).toBe(401);
      const shifted = await modify(hold, { occurrence: 2, start: other });
      expect(JSON.stringify(shifted)).not.toContain(e.id);
      const payload = body(e, shifted);
      const rows = await post("bookings", {
        ...payload,
        eventTypeId: undefined,
        privateLinkId: l.id,
      });
      expect(rows).toHaveLength(3);
      expect(JSON.stringify(rows)).not.toContain(e.id);
    });
    it("validates limits, supports long intervals and keeps one-off holds simple", async () => {
      const e = await link({ bookingLimitsCount: { month: 1 } });
      const h = await take(e);
      expect(h.series.meetings.map((m) => m.held)).toEqual([true, false, false]);
      const long = await link({
        title: "Long",
        recurrence: { frequency: "weekly", interval: 20, occurrences: 2 },
      });
      const next = await take(long, "2027-01-05T15:00:00Z", 2);
      expect(next.series.meetings[1].date).toBe("2027-05-25");
      const one = await makeInvite({ options: ["2027-01-06T09:00:00Z"] });
      expect(
        (
          await call(path, "POST", {
            slotStart: one.options[0],
            eventTypeId: one.id,
            recurrenceCount: 1,
          })
        ).status,
      ).toBe(422);
      const basic = await post(path, { slotStart: one.options[0], eventTypeId: one.id });
      expect(basic.series).toBeUndefined();
      expect((await call(plan(basic) + "?occurrence=2")).status).toBe(422);
    });
  });
}
