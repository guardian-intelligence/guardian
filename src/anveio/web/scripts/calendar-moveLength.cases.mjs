import { describe, it, expect } from "vitest";
export default function moveLengthCases({
  event,
  post,
  ok,
  call,
  booking,
  makeInvite,
  person,
  first,
  next,
}) {
  const flexible = async (overrides = {}) =>
    post("!event-types", {
      ...event,
      slotInterval: 15,
      lengthInMinutesOptions: [15, 45, 60],
      ...overrides,
    });
  const start = "2027-01-05T15:30:00.000Z";
  const proof = (b) => ({ "x-anveio-booking": b.receiptId, "if-match": String(b.version) });
  const receipt = (b) => ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId });
  const path = (b) => "!bookings/" + b.uid + "/reschedule";
  describe("reschedule duration", () => {
    it("updates the full interval, guest and organizer copy, revision, duration limits and history", async () => {
      const e = await flexible({ bookingLimitsDuration: { day: 60 } });
      const b = await post("bookings", booking(e.id));
      const moved = await post("guest/reschedule", { start, lengthInMinutes: 45 }, proof(b));
      expect(moved).toMatchObject({
        uid: b.uid,
        start,
        end: "2027-01-05T16:15:00.000Z",
        lengthInMinutes: 45,
        version: b.version + 1,
      });
      const latest = await ok("!bookings/" + b.uid);
      expect(latest.history.at(-1).reason).toContain("30 → 45 min");
      const extra = booking(e.id, "2027-01-05T10:00:00.000Z");
      expect((await call("bookings", "POST", extra)).status).toBe(409);
      const changed = await post(
        path(moved),
        { start: next, lengthInMinutes: 15 },
        { "If-Match": String(moved.version) },
      );
      expect(changed.end).toBe("2027-01-05T16:15:00.000Z");
      expect(await receipt(b)).toMatchObject({ start: next, lengthInMinutes: 15 });
      const kept = await post(path(changed), { start: first });
      expect(kept).toMatchObject({
        start: first,
        lengthInMinutes: 15,
        end: "2027-01-04T16:15:00.000Z",
      });
    });
    it("rechecks the entire resized interval and rejects malformed, unsupported and stale changes without releasing the original", async () => {
      const e = await flexible();
      const b = await post("bookings", booking(e.id));
      await post("!busy", { start: next, end: "2027-01-05T16:30:00.000Z" });
      const attempt = (lengthInMinutes) =>
        call("guest/reschedule", "POST", { start, lengthInMinutes }, proof(b));
      for (const invalid of [null, "15", 15.5, 0, -1, 17, 1441])
        expect((await attempt(invalid)).status).toBe(422);
      expect((await attempt(45)).status).toBe(409);
      expect(await receipt(b)).toMatchObject({
        start: first,
        version: b.version,
        lengthInMinutes: 30,
      });
      expect((await attempt(30)).status).toBe(200);
      expect((await attempt(15)).status).toBe(412);
      expect(await receipt(b)).toMatchObject({ start, lengthInMinutes: 30, end: next });
    });
    it("never expands a one-off, restricted alias, or seated booking into a different length", async () => {
      const one = await makeInvite();
      const b = await post("bookings", booking(one.id));
      expect(
        (await call("guest/reschedule", "POST", { start: next, lengthInMinutes: 60 }, proof(b)))
          .status,
      ).toBe(422);
      expect((await call(path(b), "POST", { start: next, lengthInMinutes: 15 })).status).toBe(422);
      await post("!bookings/" + b.uid + "/cancel", {});
      const e = await flexible();
      const l = await post("!event-types/" + e.id + "/private-links", {
        timeOptions: { starts: [first, next], lengthInMinutes: 15 },
      });
      const restricted = await post("bookings", {
        privateLinkId: l.id,
        attendee: person,
        start: first,
      });
      expect(
        (await call(path(restricted), "POST", { start: next, lengthInMinutes: 45 })).status,
      ).toBe(422);
      expect(
        (
          await call(
            "guest/reschedule",
            "POST",
            { start: next, lengthInMinutes: 30 },
            proof(restricted),
          )
        ).status,
      ).toBe(422);
      expect(
        (await post("guest/reschedule", { start: next }, proof(restricted))).lengthInMinutes,
      ).toBe(15);
      const seated = await flexible({ title: "Seats", seats: { seatsPerTimeSlot: 3 } });
      const row = await post("bookings", booking(seated.id));
      expect((await call(path(row), "POST", { start, lengthInMinutes: 45 })).status).toBe(422);
      expect(
        (await ok("guest/options", "GET", undefined, proof(row))).lengthInMinutesOptions,
      ).toEqual([]);
    });
    it("requires a fresh choice after the original length was removed and leaves a moved request pending", async () => {
      const e = await flexible({ confirmationPolicy: { type: "always" } });
      const b = await post("bookings", { ...booking(e.id), lengthInMinutes: 60 });
      await ok("!event-types/" + e.id, "PATCH", { lengthInMinutesOptions: [15, 45] });
      expect((await call(path(b), "POST", { start })).status).toBe(422);
      const result = await post("guest/reschedule", { start, lengthInMinutes: 45 }, proof(b));
      expect(result).toMatchObject({ start, lengthInMinutes: 45, status: "pending" });
    });
  });
}
