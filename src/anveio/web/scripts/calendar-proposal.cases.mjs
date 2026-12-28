import { describe, it, expect } from "vitest";

export default function proposalCases({
  event,
  makeInvite,
  booking,
  post,
  ok,
  call,
  person,
  first,
  next,
  setNow,
}) {
  const key = { "idempotency-key": crypto.randomUUID() };
  const guest = (r) => ({ "x-anveio-proposal": r.receiptId });
  const link = (data = {}) => post("!event-types", { ...event, bookingProposalCount: 2, ...data });
  const input = (e) => ({ eventTypeId: e.id, starts: [first, next], attendee: person });
  describe("guest proposes multiple times", () => {
    it("creates no bookings before host review, enforces limits and closes the receipt on confirmation", async () => {
      const e = await link({
        confirmationPolicy: { type: "always" },
        location: "Private office",
        hideLocation: true,
      });
      expect((await ok("public/anveio/design-review")).bookingProposalCount).toBe(2);
      expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
      expect(
        (await call("slots/reservations", "POST", { eventTypeId: e.id, slotStart: first })).status,
      ).toBe(422);
      const receipt = await post("proposals", input(e), key);
      expect(receipt.status).toBe("pending");
      expect(receipt.choices.map((c) => c.available)).toEqual([true, true]);
      expect(JSON.stringify(receipt)).not.toContain("Private office");
      expect((await post("proposals", input(e), key)).receiptId).toBe(receipt.receiptId);
      expect((await call("proposals", "POST", { ...input(e), starts: [first] }, key)).status).toBe(
        409,
      );
      expect((await call("proposals", "POST", input(e))).status).toBe(409);
      const data = await ok("!workspace");
      expect(data.bookings).toHaveLength(0);
      const path = "proposals/" + data.proposals[0].id;
      expect((await call(path, "GET", undefined, guest(receipt))).status).toBe(401);
      expect(
        (await call("proposal", "GET", undefined, guest({ receiptId: data.proposals[0].id })))
          .status,
      ).toBe(404);
      expect((await call(path + "/confirm", "POST", { start: first }, guest(receipt))).status).toBe(
        401,
      );
      expect(
        (await call("!" + path + "/confirm", "POST", { start: "2027-01-04T17:00:00Z" })).status,
      ).toBe(422);
      const saved = await post("!" + path + "/confirm", { start: next }, { "if-match": "1" });
      expect(saved).toMatchObject({ start: next, status: "accepted", location: "Private office" });
      expect((await call("!" + path + "/confirm", "POST", { start: first })).status).toBe(409);
      expect((await call("proposal/withdraw", "POST", {}, guest(receipt))).status).toBe(409);
      expect(await ok("proposal", "GET", undefined, guest(receipt))).toMatchObject({
        status: "confirmed",
        bookingReceiptId: saved.receiptId,
      });
      expect(await ok("!proposals?status=open")).toHaveLength(0);
      expect((await ok("!" + path)).status).toBe("confirmed");
      expect(await ok("!bookings")).toHaveLength(1);
      expect(
        (await ok("guest/options", "GET", undefined, { "x-anveio-booking": saved.receiptId }))
          .bookingProposalCount,
      ).toBeNull();
    });
    it("validates alternatives, count, visibility, questions, duration, owner access and incompatible settings", async () => {
      const field = { type: "text", label: "Role", slug: "role", required: true };
      for (const settings of [
        { seats: { seatsPerTimeSlot: 5 } },
        { recurrence: { frequency: "weekly", interval: 1, occurrences: 3 } },
        { bookingProposalCount: 6 },
      ]) {
        expect(
          (await call("!event-types", "POST", { ...event, bookingProposalCount: 2, ...settings }))
            .status,
        ).toBe(422);
      }
      expect(
        (await call("!invites", "POST", { ...event, options: [first], bookingProposalCount: 2 }))
          .status,
      ).toBe(422);
      const normal = await post("!event-types", { ...event, slug: "closed-to-proposals" });
      expect((await call("proposals", "POST", input(normal))).status).toBe(422);
      const e = await link({ bookingFields: [field] });
      expect((await call("proposals", "POST", input(e))).status).toBe(422);
      const valid = { ...input(e), bookingFieldsResponses: { role: "Staff" } };
      for (const starts of [[], [first, first], [first, next, "2027-01-06T16:00:00Z"]]) {
        expect((await call("proposals", "POST", { ...valid, starts })).status).toBe(422);
      }
      expect(
        (await call("proposals", "POST", { ...valid, starts: [first, "2027-01-04T16:05:00Z"] }))
          .status,
      ).toBe(409);
      expect((await call("proposals", "POST", valid, { "if-match": "12" })).status).toBe(412);
      expect((await call("proposals")).status).toBe(401);
      const p = await post("proposals", { ...valid, starts: [next] });
      expect(p.choices).toHaveLength(1);
      const [row] = await ok("!proposals");
      expect(row.answers.role).toBe("Staff");
      expect((await ok("!proposals/" + row.id)).answers).toEqual(row.answers);
      await post("!proposals/" + row.id + "/reject", { reason: "Unavailable" });
      expect(await ok("proposal", "GET", undefined, guest(p))).toMatchObject({
        status: "declined",
        reason: "Unavailable",
      });
    });
    it("rechecks live conflicts, hides exhausted proposals, and safely resolves competing confirmations", async () => {
      const e = await link();
      const r = await post("proposals", input(e));
      const o = await post("proposals", {
        ...input(e),
        attendee: { ...person, email: "other@example.test" },
      });
      const [a, b] = await ok("!proposals");
      const hold = await makeInvite({ options: [first] });
      expect((await ok("!proposals/" + a.id)).choices.map((x) => x.available)).toEqual([
        false,
        true,
      ]);
      expect((await call("!proposals/" + a.id + "/confirm", "POST", { start: first })).status).toBe(
        409,
      );
      const results = await Promise.all(
        [a, b].map((p) => call("!proposals/" + p.id + "/confirm", "POST", { start: next })),
      );
      expect(results.map((x) => x.status).sort((a, b) => a - b)).toEqual([200, 409]);
      expect((await ok("!workspace")).proposals).toHaveLength(0);
      await ok("!invites/" + hold.id, "PATCH", { enabled: false });
      expect(await ok("!proposals?status=open")).toHaveLength(1);
      setNow("2027-01-06T00:00:00Z");
      const statuses = await Promise.all(
        [r, o].map(async (x) => (await ok("proposal", "GET", undefined, guest(x))).status),
      );
      expect(statuses.sort((a, b) => a.localeCompare(b))).toEqual(["confirmed", "expired"]);
      expect((await ok("!workspace")).proposals).toHaveLength(0);
    });
    it("protects single-use aliases, checks versions, and supports guest withdrawal", async () => {
      const e = await link();
      const ref = await post("!event-types/" + e.id + "/private-links", { maxUsageCount: 1 });
      const data = { privateLinkId: ref.id, starts: [first, next], attendee: person };
      const r = await post("proposals", data);
      expect(JSON.stringify(r)).not.toContain(e.id);
      const [a] = await ok("!proposals");
      expect((await post("proposal/withdraw", {}, guest(r))).status).toBe("withdrawn");
      expect((await call("!proposals/" + a.id + "/confirm", "POST", { start: first })).status).toBe(
        409,
      );
      const pending = await post("proposals", data);
      const [p] = await ok("!proposals?status=open");
      await ok("!event-types/" + e.id + "/private-links/" + ref.id, "DELETE");
      expect((await ok("proposal", "GET", undefined, guest(pending))).status).toBe("expired");
      expect((await call("!proposals/" + p.id + "/confirm", "POST", { start: first })).status).toBe(
        409,
      );
      const z = await post("proposals", input(e));
      await ok("!event-types/" + e.id, "PATCH", { title: "A different event" });
      expect((await ok("proposal", "GET", undefined, guest(z))).status).toBe("expired");
    });
  });
}
