import { describe, expect, it } from "vitest";
export default function statusCases({
  post,
  ok,
  call,
  makeInvite,
  first,
  next,
  booking,
  setNow,
  person,
}) {
  const status = (e) => "!invites/" + e.id + "/status";
  describe("private live invite status", () => {
    it("keeps the organizer view private and follows only the confirmed choice", async () => {
      const e = await makeInvite({ location: "Internal call room", hideLocation: true });
      const path = status(e);
      const initial = await ok(path);
      expect(initial).toMatchObject({ state: "open", deadline: next, holdOptions: true });
      expect(initial.options.map((o) => o.start)).toEqual([first, next]);
      expect(initial).not.toHaveProperty("location");
      expect((await call(path.slice(1))).status).toBe(401);
      const r = await post("slots/reservations", { eventTypeId: e.id, slotStart: next });
      const held = await ok(path);
      expect(held.options[0]).toMatchObject({ start: first, available: true });
      expect(held.options[1]).toMatchObject({
        start: next,
        available: false,
        restrictions: ["HOLD"],
      });
      expect(JSON.stringify(held)).not.toContain(r.uid);
      const b = await post("bookings", {
        ...booking(e.id, next),
        reservationUid: r.uid,
        notes: "Personal information",
      });
      const confirmed = await ok(path);
      expect(confirmed).toMatchObject({ state: "accepted", options: [] });
      expect(confirmed.booking).toEqual({
        uid: b.uid,
        name: person.name,
        guestTimeZone: person.timeZone,
        start: next,
        end: b.end,
      });
      for (const detail of [b.attendee.email, b.receiptId, b.notes, "Internal call room"])
        expect(JSON.stringify(confirmed)).not.toContain(detail);
      const unauthed = await call(path.slice(1), "GET", undefined, {
        "X-Anveio-Booking": b.receiptId,
      });
      expect(unauthed.status).toBe(401);
      expect(await unauthed.text()).not.toContain(person.name);
      await post("guest/cancel", {}, { "X-Anveio-Booking": b.receiptId });
      expect(await ok(path)).toMatchObject({ state: "cancelled", options: [] });
      expect((await call("i/" + e.id)).status).toBe(410);
    });
    it("reports pending, confirmed, requested and moved times after a review", async () => {
      const e = await makeInvite({ confirmationPolicy: { type: "always" } });
      const b = await post("bookings", booking(e.id));
      const path = status(e);
      expect(await ok(path)).toMatchObject({
        state: "pending",
        booking: { name: person.name, start: first },
        options: [],
      });
      await post("!bookings/" + b.uid + "/confirm", {});
      expect((await ok(path)).state).toBe("accepted");
      await post("!bookings/" + b.uid + "/request-reschedule", {});
      expect((await ok(path)).state).toBe("reschedule");
      await post("guest/reschedule", { start: next }, { "X-Anveio-Booking": b.receiptId });
      expect(await ok(path)).toMatchObject({ booking: { start: next }, options: [] });
    });
    it("never opens a declined invite for the next guest", async () => {
      const e = await makeInvite({ confirmationPolicy: { type: "always" } });
      const b = await post("bookings", booking(e.id));
      await post("!bookings/" + b.uid + "/decline", {});
      expect(await ok(status(e))).toMatchObject({ state: "rejected", options: [] });
      expect((await call("i/" + e.id)).status).toBe(410);
    });
    it("hides unavailable, paused and expired choices, and handles deletion", async () => {
      const e = await makeInvite({ minimumBookingNotice: 30 });
      const path = "!invites/" + e.id;
      const changed = await ok(path, "PATCH", { enabled: false });
      expect(await ok(status(e))).toMatchObject({
        state: "paused",
        version: changed.version,
        options: [],
      });
      await ok(path, "PATCH", { enabled: true });
      const busy = await post("!busy", {
        title: "Other appointment",
        start: first,
        end: "2027-01-04T16:20:00Z",
      });
      const blocked = await ok(status(e));
      expect(blocked.options.map((o) => o.available)).toEqual([false, true]);
      expect(JSON.stringify(blocked)).not.toContain(busy.title);
      setNow("2027-01-05T15:30Z");
      expect(await ok(status(e))).toMatchObject({
        state: "expired",
        options: [],
        deadline: "2027-01-05T15:30:00.000Z",
      });
      await ok(path, "DELETE");
      expect((await call(status(e))).status).toBe(404);
    });
  });
}
