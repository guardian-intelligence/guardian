import { describe, it, expect } from "vitest";
export default function offerCases({
  post,
  ok,
  call,
  event,
  booking,
  first,
  next,
  request,
  makeInvite,
  setNow,
}) {
  const busy = "!calendars/busy-times?dateFrom=2027-01-04&dateTo=2027-01-05";
  const times = async (e) =>
    (await ok("slots?format=range&start=2027-01-04&end=2027-01-05&eventTypeId=" + e.id))[
      "2027-01-04"
    ]?.map((r) => r.start) ?? [];
  const patch = (e, value) => ok("!invites/" + e.id, "PATCH", value);
  describe("proposal holds", () => {
    it("protects options including buffers, and only keeps the chosen meeting busy", async () => {
      const e = await post("!event-types", event);
      const i = await makeInvite({ afterEventBuffer: 15 });
      expect(i.holdOptions).toBe(true);
      expect((await ok("i/" + i.id)).options).toHaveLength(2);
      const occupied = await ok(busy);
      expect(occupied).toHaveLength(2);
      expect(occupied[0]).toMatchObject({ start: first, end: "2027-01-04T16:45:00.000Z" });
      expect(await times(e)).not.toContain(first);
      expect(await times(e)).not.toContain("2027-01-04T16:30:00.000Z");
      expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
      expect(
        (await call("!bookings/force/owner", "POST", { ...booking(e.id), allowConflicts: true }))
          .status,
      ).toBe(409);
      expect(
        (await call("slots/reservations", "POST", { eventTypeId: e.id, slotStart: next })).status,
      ).toBe(409);
      expect((await call("!invites", "POST", request)).status).toBe(409);
      const held = await post("slots/reservations", { eventTypeId: i.id, slotStart: first });
      await post("bookings", { ...booking(i.id), reservationUid: held.uid });
      expect(await ok(busy)).toHaveLength(1);
      expect((await post("bookings", booking(e.id, next))).start).toBe(next);
    });
    it("follows edits, pause, deletion and expiry without abandoned holds, and prevents reactivation on conflict", async () => {
      const e = await post("!event-types", event);
      const i = await makeInvite();
      await patch(i, { options: [first] });
      expect((await ok(busy)).map((h) => h.start)).toEqual([first]);
      await patch(i, { enabled: false });
      expect(await ok(busy)).toHaveLength(0);
      const other = await makeInvite({ options: [first] });
      expect((await call("!invites/" + i.id, "PATCH", { enabled: true })).status).toBe(409);
      await ok("!invites/" + other.id, "DELETE");
      expect(await ok(busy)).toHaveLength(0);
      const cutoff = "2027-01-02T00:00:00Z";
      await patch(i, { enabled: true, expiresAt: cutoff });
      expect(await times(e)).not.toContain(first);
      setNow(cutoff);
      expect(await times(e)).toContain(first);
      expect(await ok(busy)).toHaveLength(0);
      await post("bookings", booking(e.id));
    });
    it("releases remaining options atomically even after one has passed, without closing the invitation or discarding an active guest form", async () => {
      const i = await makeInvite();
      setNow("2027-01-04T17:00:00Z");
      const reservation = await post("slots/reservations", { eventTypeId: i.id, slotStart: next });
      const path = "!invites/" + i.id;
      expect((await call(path.slice(1), "PATCH", { holdOptions: false })).status).toBe(401);
      expect((await call(path, "PATCH", { holdOptions: false }, { "if-match": "42" })).status).toBe(
        412,
      );
      const released = await ok(
        path,
        "PATCH",
        { holdOptions: false },
        { "if-match": String(i.version) },
      );
      expect(released).toMatchObject({ enabled: true, holdOptions: false, version: i.version + 1 });
      expect((await ok("!event-types/" + i.id + "/history"))[0].changed).toEqual(["holdOptions"]);
      expect(
        (await post("bookings", { ...booking(i.id, next), reservationUid: reservation.uid })).start,
      ).toBe(next);
      expect((await call(path, "PATCH", { holdOptions: false })).status).toBe(409);
    });
    it("releases on notice, opt out, or decline and permits overlapping alternatives within one invite", async () => {
      const e = await post("!event-types", event);
      const i = await makeInvite({
        options: [first, "2027-01-04T16:15:00Z", next],
        minimumBookingNotice: 30,
        confirmationPolicy: { type: "always" },
      });
      expect((await ok("i/" + i.id)).options).toHaveLength(3);
      await patch(i, { holdOptions: false });
      expect(await times(e)).toContain(first);
      await patch(i, { holdOptions: true });
      setNow("2027-01-04T15:30:00Z");
      expect((await ok(busy))[0].start).toBe("2027-01-04T16:15:00.000Z");
      const b = await post("bookings", booking(i.id, next));
      expect(await ok(busy)).toHaveLength(1);
      await post("!bookings/" + b.uid + "/decline", {});
      expect(await ok(busy)).toHaveLength(0);
      expect(
        (await call("!event-types", "POST", { ...event, slug: "bad-options", holdOptions: true }))
          .status,
      ).toBe(422);
    });
  });
}
