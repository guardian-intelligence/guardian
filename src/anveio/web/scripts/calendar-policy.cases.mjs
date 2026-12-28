import { describe, it, expect } from "vitest";
export default function policyCases({
  ok,
  call,
  post,
  booking,
  event,
  first,
  next,
  person,
  setNow,
  advance,
  makeInvite,
}) {
  const link = (settings = {}) => post("!event-types", { ...event, ...settings });
  const receipt = (b) => ({ "x-anveio-booking": b.receiptId });
  const get = (b) => ok("guest", "GET", undefined, receipt(b));
  const cancel = (b, reason) => post("guest/cancel", { cancellationReason: reason }, receipt(b));
  const attempt = (b, owner = false) =>
    call(
      owner ? "!bookings/" + b.uid + "/cancel" : "guest/cancel",
      "POST",
      { cancellationReason: "  " },
      owner ? {} : receipt(b),
    );
  describe("link change policies", () => {
    it("requires a trimmed reason only on the configured side, with no partial series cancellation", async () => {
      for (const [i, policy] of ["host", "attendee", "both", "none"].entries()) {
        const e = await link({
          slug: "policy-" + i,
          cancellationReasonPolicy: policy,
          recurrence: { occurrences: 2, frequency: "weekly", interval: 1 },
        });
        const [a, b] = await post("bookings", booking(e.id, first));
        const host = policy === "host" || policy === "both";
        const guest = policy === "attendee" || policy === "both";
        expect(a.cancellationReasonRequired).toBe(guest);
        if (guest) {
          expect(
            (await call("guest/cancel", "POST", { cancelSubsequentBookings: true }, receipt(a)))
              .status,
          ).toBe(422);
          expect((await get(b)).status).toBe("accepted");
        }
        expect((await attempt(a, true)).status).toBe(host ? 422 : 200);
        if (host)
          await post("!bookings/" + a.uid + "/cancel", { cancellationReason: "Not available" });
        expect((await attempt(b)).status).toBe(guest ? 422 : 200);
        if (guest) expect((await cancel(b, "  family  ")).status).toBe("cancelled");
        if (guest) expect((await ok("!bookings/" + b.uid)).history.at(-1).reason).toBe("family");
      }
    });
    it("applies the same minute cutoff to listings, guest writes and guest options, with an inclusive boundary", async () => {
      const e = await link({
        disableRescheduling: { minutesBefore: 60 },
        disableCancelling: { disabled: true },
      });
      const b = await post("bookings", booking(e.id));
      const q = "slots?eventTypeId=" + e.id + "&start=2027-01-04&end=2027-01-05";
      expect(b.rescheduleBefore).toBe("2027-01-04T15:00:00.000Z");
      setNow(b.rescheduleBefore);
      expect((await ok("guest/options", "GET", undefined, receipt(b))).id).toBe(e.id);
      expect((await get(b)).disableRescheduling).toBe(false);
      advance(1);
      expect((await get(b)).disableRescheduling).toBe(true);
      expect((await call(q, "GET", undefined, receipt(b))).status).toBe(403);
      expect((await call("guest/options", "GET", undefined, receipt(b))).status).toBe(403);
      expect((await call("guest/reschedule", "POST", { start: next }, receipt(b))).status).toBe(
        403,
      );
      expect((await attempt(b)).status).toBe(403);
      expect((await post("!bookings/" + b.uid + "/reschedule", { start: next })).start).toBe(next);
      await ok("!event-types/" + e.id, "PATCH", { disableRescheduling: { disabled: true } });
      expect((await get(b)).disableRescheduling).toBe(true);
      expect(
        (
          await call("!event-types/" + e.id, "PATCH", {
            disableRescheduling: { disabled: true, minutesBefore: 30 },
          })
        ).status,
      ).toBe(422);
    });
    it("requires opt-in to move a past appointment and clears its old attendance without losing the history", async () => {
      const e = await link();
      const b = await post("bookings", booking(e.id));
      setNow("2027-01-04T17:00:00Z");
      const path = "!bookings/" + b.uid;
      await post(path + "/mark-absent", {
        host: true,
        attendees: [{ email: person.email, absent: true }],
      });
      expect((await get(b)).disableRescheduling).toBe(true);
      expect((await call("guest/reschedule", "POST", { start: next }, receipt(b))).status).toBe(
        409,
      );
      await ok("!event-types/" + e.id, "PATCH", { allowReschedulingPastBookings: true });
      expect((await get(b)).disableRescheduling).toBe(false);
      expect((await ok("guest/options", "GET", undefined, receipt(b))).id).toBe(e.id);
      expect((await post("guest/reschedule", { start: next }, receipt(b))).start).toBe(next);
      const row = await ok(path);
      expect(row.absent).toBe(false);
      expect(row.hostAbsent).toBeFalsy();
      expect(row.history.at(-1).reason).toContain(first);
    });
    it("requires a fresh booking while preserving the canceled record, and never reopens a spent or revoked link", async () => {
      const e = await link({ allowReschedulingCancelledBookings: true });
      const firstBooking = await post("bookings", booking(e.id));
      expect((await cancel(firstBooking)).bookAgain).toBe("/calendar/p/anveio/design-review");
      const again = await post("bookings", booking(e.id));
      expect(again.uid).not.toBe(firstBooking.uid);
      expect((await get(firstBooking)).status).toBe("cancelled");
      await cancel(again);
      const one = await makeInvite({ allowReschedulingCancelledBookings: true });
      const picked = await post("bookings", booking(one.id));
      expect((await cancel(picked)).bookAgain).toBe(null);
      for (const maxUsageCount of [1, 2]) {
        const url = "!event-types/" + e.id + "/private-links";
        const alias = await post(url, { maxUsageCount });
        const booked = await post("bookings", {
          privateLinkId: alias.id,
          attendee: person,
          start: first,
        });
        const after = await cancel(booked);
        expect(after.bookAgain).toBe(maxUsageCount === 1 ? null : "/calendar/i/" + alias.id);
        expect(JSON.stringify(after)).not.toContain(e.id);
        await ok(url + "/" + alias.id, "DELETE");
        expect((await get(booked)).bookAgain).toBe(null);
      }
      await ok("!event-types/" + e.id, "PATCH", { enabled: false });
      expect((await get(firstBooking)).bookAgain).toBe(null);
    });
  });
}
