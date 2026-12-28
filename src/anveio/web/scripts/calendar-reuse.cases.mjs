import { describe, it, expect } from "vitest";
export default function reuseCases({
  ok,
  post,
  call,
  person,
  first,
  next,
  makeInvite,
  booking,
  event,
  setNow,
}) {
  const from = (id) => "!workspace?view=composer&template=" + id;
  describe("starting a new private invitation", () => {
    it("projects only reusable controls even after a guest answered and booked", async () => {
      const settings = {
        title: "Research",
        organizerName: "Casey",
        allowGuests: false,
        lengthInMinutes: 35,
        timeZone: "Pacific/Auckland",
        holdOptions: true,
        hideLocation: true,
        minimumBookingNotice: 30,
        beforeEventBuffer: 5,
        afterEventBuffer: 3,
        confirmationPolicy: { type: "always" },
      };
      const old = await makeInvite({
        ...settings,
        location: "Old private room",
        description: "Old meeting only",
        expiresAt: "2027-01-04T08:00:00Z",
        tags: ["internal"],
        systemFields: [{ field: "email", requireEmails: ["@example.test"] }],
        bookingFields: [{ slug: "project", type: "text", label: "Project" }],
      });
      const start = await ok(from(old.id));
      expect(start.template).toEqual({
        ...settings,
        bookingFields: old.bookingFields,
        systemFields: old.systemFields,
      });
      const b = await post("bookings", {
        ...booking(old.id),
        notes: "Private note",
        bookingFieldsResponses: { project: "Sensitive work" },
      });
      const projected = await ok(from(old.id));
      expect(projected).not.toHaveProperty("invite");
      expect(projected.template).toEqual(start.template);
      for (const privateValue of [
        old.id,
        first,
        next,
        old.expiresAt,
        old.description,
        old.location,
        b.uid,
        b.receiptId,
        person.name,
        person.email,
        b.notes,
        "Sensitive work",
        "internal",
      ])
        expect(JSON.stringify(projected)).not.toContain(privateValue);
      expect(
        (await call(from(old.id).slice(1), "GET", undefined, { "X-Anveio-Booking": b.receiptId }))
          .status,
      ).toBe(401);
      expect(
        (await call("!invites", "POST", { ...projected.template, options: [first] })).status,
      ).toBe(409);
      const fresh = await post("!invites", { ...projected.template, options: [next] });
      expect(fresh.id).not.toBe(old.id);
      expect(fresh).toMatchObject({
        ...settings,
        options: [next],
        location: "",
        description: "",
        expiresAt: null,
        version: 1,
      });
      expect((await ok("!invites/" + old.id + "/status")).booking.uid).toBe(b.uid);
      expect((await call("i/" + old.id)).status).toBe(410);
    });
    it("keeps outstanding holds and starts from a clean state after expiry", async () => {
      const e = await makeInvite({ options: [first], expiresAt: "2027-01-02T06:00:00Z" });
      const { template } = await ok(from(e.id));
      expect((await call("!invites", "POST", { ...template, options: [first] })).status).toBe(409);
      setNow("2027-01-03T00:00:00Z");
      expect((await ok(from(e.id))).template).toEqual(template);
      const fresh = await post("!invites", { ...template, options: [first] });
      expect(fresh.id).not.toBe(e.id);
      expect(fresh.expiresAt).toBeNull();
    });
    it("preserves email domain rules but never clones or drops address-specific rules", async () => {
      for (const p of [
        { systemFields: [{ field: "email", requireEmails: ["casey@example.test"] }] },
        {
          bookingFields: [
            {
              label: "Second address",
              type: "email",
              slug: "other",
              excludeEmails: ["casey@example.test"],
            },
          ],
        },
      ]) {
        const e = await makeInvite({ ...p, holdOptions: false });
        expect((await ok("!invites/" + e.id + "/status")).canReuse).toBe(false);
        const res = await call(from(e.id));
        expect(res.status).toBe(422);
        expect(await res.text()).not.toContain("casey@example.test");
      }
    });
    it("separates edits and reusable links from one-off templates", async () => {
      const old = await makeInvite();
      const reusable = await post("!event-types", event);
      expect((await call(from(reusable.id))).status).toBe(404);
      expect((await call(from(old.id) + "&edit=" + old.id)).status).toBe(422);
      expect((await call(from(old.id) + "&template=" + old.id)).status).toBe(422);
      expect((await call("!workspace?template=" + old.id)).status).toBe(422);
      await ok("!invites/" + old.id, "DELETE");
      expect((await call(from(old.id))).status).toBe(404);
      expect(await ok("!workspace?view=composer")).not.toHaveProperty("template");
    });
  });
}
