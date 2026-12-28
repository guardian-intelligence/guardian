import { describe, it, expect } from "vitest";
export default function seatsCases({ ok, post, call, booking, first, event, next, person }) {
  const make = (custom = {}) =>
    post("!event-types", {
      ...event,
      seats: { seatsPerTimeSlot: 3, showAvailabilityCount: true },
      confirmationPolicy: { type: "always" },
      ...custom,
    });
  const claim = (e, name, start = first) =>
    post("bookings", {
      ...booking(e.id, start),
      attendee: { ...person, name, email: name + "@example.test" },
    });
  const receipt = (b) => ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId });
  const session = (b) => "!bookings/" + b.sessionUid;
  const selected = (...items) => ({ seatUids: items.map((b) => b.seatUid) });
  const show = (b) => ok("!bookings/by-seat/" + b.seatUid);
  const available = async (e) =>
    (await ok("slots?start=2027-01-04&end=2027-01-04&format=range&eventTypeId=" + e.id))[
      "2027-01-04"
    ] ?? [];
  describe("seated meetings", () => {
    it("sends the named receipt and only the current seat roster on direct review", async () => {
      const e = await make();
      const [a, b, c] = [
        await claim(e, "Kori"),
        await claim(e, "Mika"),
        await claim(e, "Lin", next),
      ];
      await post("!bookings/" + b.uid + "/note", { note: "Unrelated seat note" });
      const view = await ok("!workspace?view=appointment&uid=" + a.uid);
      expect(view.booking.receiptId).toBe(a.receiptId);
      expect(new Set(view.bookings.map((x) => x.uid))).toEqual(new Set([a.uid, b.uid]));
      expect(view.bookings.find((x) => x.uid === b.uid).attendee.name).toBe("Mika");
      for (const hidden of [b.receiptId, c.uid, c.receiptId, "Unrelated seat note"])
        expect(JSON.stringify(view)).not.toContain(hidden);
    });
    it("reviews specific seats atomically, records decisions once and protects private receipts", async () => {
      const e = await make(),
        a = await claim(e, "Alex"),
        b = await claim(e, "Brook"),
        c = await claim(e, "Chris", next);
      expect(a.seatUid).toBeTruthy();
      expect(a.sessionUid).toBe(b.sessionUid);
      expect(a.seatUid).not.toBe(b.seatUid);
      expect(c.sessionUid).not.toBe(a.sessionUid);
      expect(a).not.toHaveProperty("seatApproval");
      expect((await call("bookings/by-seat/" + a.seatUid)).status).toBe(401);
      expect((await call(session(a).slice(1) + "/seats/confirm", "POST", selected(a))).status).toBe(
        401,
      );
      expect((await call("!bookings/" + a.uid + "/confirm", "POST", {})).status).toBe(422);
      expect((await call(session(a) + "/seats/confirm", "POST", selected(a, c))).status).toBe(404);
      expect((await call(session(a) + "/seats/decline", "POST", selected(a, a))).status).toBe(422);
      expect(
        (
          await call(session(a) + "/seats/confirm", "POST", {
            ...selected(a, b),
            versions: { [a.seatUid]: 1, [b.seatUid]: 8 },
          })
        ).status,
      ).toBe(409);
      expect((await receipt(a)).status).toBe("pending");
      expect(await post(session(a) + "/seats/confirm", selected(a))).toEqual({
        confirmedSeatUids: [a.seatUid],
      });
      expect(await post("!bookings/" + a.uid + "/seats/confirm", selected(a, b))).toEqual({
        confirmedSeatUids: [b.seatUid],
      });
      expect((await receipt(a)).status).toBe("accepted");
      expect(await receipt(a)).not.toHaveProperty("otherAttendees");
      expect((await ok(session(a))).attendees).toHaveLength(2);
      expect((await ok(session(a) + "/attendees/" + b.seatUid)).confirmationStatus).toBe(
        "accepted",
      );
      expect(
        await post(session(b) + "/seats/decline", {
          ...selected(b),
          reason: "Requested a later date",
        }),
      ).toEqual({ declinedSeatUids: [b.seatUid] });
      expect(await post(session(b) + "/seats/decline", selected(b))).toEqual({
        declinedSeatUids: [],
      });
      expect((await ok("!bookings/" + b.uid)).history.at(-1).reason).toBe("Requested a later date");
      expect((await show(b)).attendees[0].confirmationStatus).toBe("rejected");
      expect((await show(a)).occupiedSeats).toBe(1);
      expect((await receipt(b)).status).toBe("rejected");
      expect((await call(session(a) + "/seats/confirm", "POST", selected(b))).status).toBe(409);
    });
    it("keeps one seat reference on a move, retains cancelled seats and never mixes other live guests into a closed receipt", async () => {
      const e = await make({ confirmationPolicy: null }),
        a = await claim(e, "Arden"),
        b = await claim(e, "Beau"),
        c = await claim(e, "Chris", next);
      expect((await call(session(a) + "/seats/decline", "POST", selected(a))).status).toBe(422);
      const moved = await post(session(a) + "/reschedule", { seatUid: a.seatUid, start: next });
      expect(moved.seatUid).toBe(a.seatUid);
      expect(moved.sessionUid).toBe(c.sessionUid);
      expect((await show(a)).start).toBe(next);
      expect((await show(a)).occupiedSeats).toBe(2);
      expect((await show(b)).occupiedSeats).toBe(1);
      expect((await call(session(b) + "/cancel", "POST", { seatUid: a.seatUid })).status).toBe(404);
      expect((await call(session(c) + "/cancel", "POST", {})).status).toBe(422);
      await post(session(c) + "/cancel", {
        seatUid: a.seatUid,
        cancellationReason: "Schedule changed",
      });
      const old = await show(a);
      expect(old.attendees).toHaveLength(1);
      expect(old.attendees[0].status).toBe("cancelled");
      expect(old.attendees[0]).not.toHaveProperty("confirmationStatus");
      expect((await show(c)).occupiedSeats).toBe(1);
      expect((await receipt(a)).status).toBe("cancelled");
      expect((await receipt(c)).status).toBe("accepted");
    });
    it("counts times once under host and duration limits while counting holds, capacity and anonymous demand signals separately", async () => {
      const e = await make({
        seats: { seatsPerTimeSlot: 6 },
        bookingLimitsCount: { day: 1 },
        bookingLimitsDuration: { day: 30 },
      });
      const a = await claim(e, "Taylor");
      const hold = await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
      await claim(e, "Robin");
      expect(await available(e)).toEqual([{ start: first, end: a.end, seatNotice: "filling" }]);
      await claim(e, "Third");
      await claim(e, "Fourth");
      expect((await available(e))[0].seatNotice).toBe("almost-full");
      expect((await available(e))[0]).not.toHaveProperty("seatsRemaining");
      await claim(e, "Fifth");
      expect(await available(e)).toEqual([]);
      await ok("slots/reservations/" + hold.uid, "DELETE");
      expect((await available(e))[0].start).toBe(first);
      expect(
        (await call("!event-types/" + e.id, "PATCH", { seats: { seatsPerTimeSlot: 4 } })).status,
      ).toBe(409);
      expect((await call("!event-types/" + e.id, "PATCH", { seats: null })).status).toBe(409);
      expect(
        (
          await call("!event-types/" + e.id, "PATCH", {
            recurrence: { frequency: "weekly", occurrences: 2 },
          })
        ).status,
      ).toBe(422);
      expect(
        (await call("bookings", "POST", { ...booking(e.id), guests: ["more@example.test"] }))
          .status,
      ).toBe(422);
      await claim(e, "Sixth");
      expect(await available(e)).toEqual([]);
      expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
    });
    it("keeps a revised seat location out of existing, later and moved pending receipts", async () => {
      const e = await make({ location: "Original room", seats: { seatsPerTimeSlot: 5 } });
      const a = await claim(e, "First"),
        b = await claim(e, "Other");
      await ok("!bookings/" + a.uid + "/location", "PATCH", {
        location: { type: "address", address: "Private room" },
      });
      const c = await claim(e, "Later"),
        d = await claim(e, "Moving", next);
      await post("!bookings/" + d.uid + "/reschedule", { start: first });
      for (const row of [a, b, c, d]) {
        expect((await receipt(row)).location).toBe("Provided after confirmation");
        expect((await ok("!bookings/" + row.uid)).location).toBe("Private room");
      }
      await post(session(a) + "/seats/confirm", selected(a, c));
      expect((await receipt(a)).location).toBe("Private room");
      expect((await receipt(c)).location).toBe("Private room");
      expect(JSON.stringify(await receipt(b))).not.toContain("Private room");
    });
    it("shows accepted names only under the sharing setting at booking time and now, keeps a common location and closes sharing immediately", async () => {
      const e = await make({ confirmationPolicy: null }),
        a = await claim(e, "Private");
      const path = "!event-types/" + e.id;
      await ok(path, "PATCH", { seats: { seatsPerTimeSlot: 4, showAttendeeInfo: true } });
      const b = await claim(e, "Jules");
      expect((await receipt(b)).otherAttendees).toEqual([]);
      await ok("!bookings/" + a.uid + "/location", "PATCH", { location: "Conference hall" });
      expect((await receipt(b)).location).toBe("Conference hall");
      const c = await claim(e, "Aki");
      expect(c.location).toBe("Conference hall");
      expect(c.otherAttendees).toEqual(["Jules"]);
      expect(JSON.stringify(c)).not.toContain("jules@example.test");
      expect((await receipt(a)).otherAttendees.sort()).toEqual(["Aki", "Jules"]);
      await ok(path, "PATCH", { seats: { seatsPerTimeSlot: 4, showAttendeeInfo: false } });
      expect(await receipt(c)).not.toHaveProperty("otherAttendees");
    });
  });
}
