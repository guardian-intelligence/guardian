import { describe, it, expect } from "vitest";
export default function defaultsCases({
  call,
  ok,
  post,
  event,
  booking,
  first,
  next,
  person,
  setNow,
}) {
  const v2 = { "cal-api-version": "2026-06-12" };
  const phoneOnly = [
    { field: "email", required: false, hidden: true },
    { field: "attendeePhoneNumber", required: true, hidden: false },
  ];
  const extra = { field: "custom", type: "shortText", label: "Company", slug: "Company_Name" };
  const attendee = { name: "Luca Taylor", phoneNumber: "+1 202 555 0100", timeZone: "UTC" };
  const create = (bookingFields, props = {}) =>
    post("!event-types", { ...event, ...props, bookingFields }, v2);
  const path = (e) => "!event-types/" + e.id + "/booking-fields";
  const link = (e) => "public/anveio/" + e.slug;
  describe("default booking fields", () => {
    it("round-trips versioned defaults, mixed fields and user-only answers with standard reset and partial update semantics", async () => {
      const e = await create([
        ...phoneOnly,
        extra,
        { field: "smsReminderNumber", label: "Read only" },
      ]);
      const get = () => ok(path(e), "GET", undefined, v2);
      expect((await get()).map((f) => f.slug)).toEqual([
        "name",
        "email",
        "attendeePhoneNumber",
        "location",
        "title",
        "notes",
        "guests",
        "rescheduleReason",
        "Company_Name",
      ]);
      expect(e.bookingFields).toEqual(await get());
      expect((await ok(path(e))).map((f) => f.slug)).toEqual(["Company_Name"]);
      expect((await ok(link(e))).systemFields.some((f) => f.field === "email")).toBe(false);
      await post(
        path(e),
        {
          bookingFields: [
            { field: "custom", type: "longText", slug: "Background", label: "Background" },
          ],
        },
        v2,
      );
      const rows = await ok(
        path(e),
        "PATCH",
        {
          bookingFields: [
            { slug: "name", variant: "splitName", lastNameRequired: true },
            { slug: "Company_Name", label: "Your company" },
            { slug: "Background", required: true },
          ],
        },
        v2,
      );
      expect(rows[0]).toMatchObject({ variant: "splitName", lastNameRequired: true });
      expect(rows.at(-2)).toMatchObject({ ...extra, label: "Your company" });
      await ok(path(e) + "/Background", "DELETE", undefined, v2);
      const reset = await ok(
        path(e),
        "PUT",
        { bookingFields: [{ field: "notes", required: true }] },
        v2,
      );
      expect(reset.map((f) => f.slug)).not.toContain("Company_Name");
      expect(reset[0].variant).toBe("fullName");
      expect(reset.find((f) => f.field === "email")).toMatchObject({
        required: true,
        hidden: false,
      });
      expect(reset.find((f) => f.field === "notes").required).toBe(true);
      expect((await call("bookings", "POST", booking(e.id))).status).toBe(422);
      expect((await post("bookings", { ...booking(e.id), notes: "Ok" })).notes).toBe("Ok");
    });
    it("rejects immutable keys, hidden required inputs, missing contact, duplicate patches and invalid default mutation", async () => {
      const e = await create([extra]);
      for (const [method, bookingFields] of [
        ["POST", [{ field: "name", variant: "fullName" }]],
        ["PUT", []],
        ["PUT", [{ field: "name", slug: "email" }]],
        ["PUT", [{ field: "email", hidden: true }]],
        ["PUT", [{ field: "email", required: false }]],
        ["PUT", [{ field: "email" }, { field: "email" }]],
        ["PUT", [{ ...extra, slug: "notes" }]],
        ["PATCH", [{ slug: "name", required: false }]],
        ["PATCH", [{ slug: "name" }]],
        [
          "PATCH",
          [
            { slug: "email", label: "First" },
            { slug: "email", label: "Second" },
          ],
        ],
        ["PATCH", [{ slug: "Company_Name", type: "longText" }]],
        ["PATCH", [{ slug: "email", field: "notes" }]],
        ["PATCH", [{ slug: "email", hidden: null }]],
        ["PATCH", [{ slug: "smsReminderNumber", label: "Try" }]],
      ]) {
        expect(
          (await call(path(e), method, { bookingFields }, v2)).status,
          JSON.stringify(bookingFields),
        ).toBe(422);
      }
      expect((await call(path(e) + "/email", "DELETE", undefined, v2)).status).toBe(422);
      expect((await ok(path(e), "GET", undefined, v2)).at(-1)).toMatchObject(extra);
    });
    it("supports a split name, topic, guest, domain requirements and move reason independently", async () => {
      const e = await create([
        { field: "name", variant: "splitName", lastNameRequired: true },
        { field: "email", requireEmails: ["@EXAMPLE.test"], excludeEmails: ["deny@example.test"] },
        { field: "title", required: true, hidden: false },
        { field: "notes", hidden: true },
        { field: "guests", required: true },
        { field: "rescheduleReason", required: true },
      ]);
      expect(JSON.stringify(await ok(link(e)))).not.toMatch(
        /@example.test|requireEmails|excludeEmails/,
      );
      const input = {
        ...booking(e.id),
        attendee: { ...person, name: "Alex Lee" },
        title: "Prepare for review",
        guests: ["staff@example.test"],
      };
      for (const delta of [
        { attendee: person },
        { attendee: { ...input.attendee, email: "DENY@example.test" } },
        { attendee: { ...input.attendee, email: "x@nested.example.test" } },
        { notes: "not asked" },
        { title: " " },
        { guests: [] },
      ]) {
        expect((await call("bookings", "POST", { ...input, ...delta })).status).toBe(422);
      }
      const b = await post("bookings", input);
      expect(b.topic).toBe(input.title);
      expect(b.title).toBe(e.title);
      const h = { "x-anveio-booking": b.receiptId };
      expect((await call("guest/reschedule", "POST", { start: next }, h)).status).toBe(422);
      expect(
        (await post("guest/reschedule", { start: next, reschedulingReason: "Out of town" }, h))
          .start,
      ).toBe(next);
    });
    it("deduplicates formatted phone-only bookings and keeps separate guests, contacts, no-show records and previews", async () => {
      const e = await create(phoneOnly, { bookerActiveBookingsLimit: 1 });
      await post("!workflows", {
        name: "Save",
        activation: { isActiveOnAllEventTypes: true },
        trigger: { type: "newEvent" },
        steps: [
          { action: "add_to_contacts" },
          { action: "email_attendee", message: { subject: "Test", text: "Local only" } },
        ],
      });
      const data = { eventTypeId: e.id, start: first, attendee, guests: ["extra@example.test"] };
      for (const who of [
        person,
        { ...attendee, email: person.email },
        { ...attendee, phoneNumber: "555" },
        { ...attendee, phoneNumber: undefined },
      ]) {
        expect((await call("bookings", "POST", { ...data, attendee: who })).status).toBe(422);
      }
      const b = await post("bookings", data);
      expect(b.attendee).toMatchObject({ ...attendee, email: "" });
      expect(
        (
          await call("bookings", "POST", {
            ...data,
            start: next,
            attendee: { ...attendee, phoneNumber: "+12025550100" },
          })
        ).status,
      ).toBe(409);
      await post("bookings", {
        ...data,
        start: next,
        attendee: { ...attendee, phoneNumber: "+12025550101" },
      });
      expect((await ok("!contacts")).map((c) => c.phone)).toEqual(
        expect.arrayContaining([attendee.phoneNumber, "+12025550101"]),
      );
      expect(await ok("!contacts/suggestions")).toHaveLength(0);
      expect((await ok("!outbox")).map((m) => m.action)).toEqual([
        "add_to_contacts",
        "add_to_contacts",
      ]);
      setNow("2027-01-04T18:00:00Z");
      const saved = await post("!bookings/" + b.uid + "/mark-absent", {
        absent: true,
        attendees: [{ email: data.guests[0], absent: false }],
      });
      expect(saved.absent).toBe(true);
      expect(saved.absentGuests).toEqual([]);
    });
  });
}
