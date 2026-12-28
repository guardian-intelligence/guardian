import { describe, expect, it } from "vitest";
import { meetingDocument } from "../src/calendar/bookingDocument";
import { calendarFile } from "../src/calendar/ical";
export default function placesCases({
  makeInvite,
  call,
  ok,
  post,
  first,
  next,
  person,
  event,
  booking,
}) {
  const link = "https://rooms.example.test/office/hidden11?mode=call";
  const room = "Room 109, south door";
  const choices = [
    { type: "link", link, label: "Online" },
    { type: "custom", location: room, label: "South studio" },
    { type: "address", address: "Public park", public: true },
    { type: "attendeePhone" },
  ];
  const approval = { type: "always" };
  const actor = (b) => ({ "x-anveio-booking": b.receiptId });
  const get = (b) => ok("guest", "GET", undefined, actor(b));
  const reusable = (options) => post("!event-types", { ...event, ...options });
  describe("meeting location choices", () => {
    it("keeps private details off all public surfaces and reveals only the selected place after approval", async () => {
      const e = await reusable({
        locations: choices,
        confirmationPolicy: approval,
        customName: "{Link title} at {Location}",
      });
      const alias = await post("!event-types/" + e.id + "/private-links", {});
      const listed = await ok("i/" + alias.id);
      expect(listed.locationOptions).toEqual([
        { type: "link", index: 0, label: "Online", hidden: true },
        { type: "custom", index: 1, label: "South studio", hidden: true },
        { type: "address", index: 2, label: "Public park", hidden: false },
        { type: "attendeePhone", index: 3, label: "Call me", hidden: false },
      ]);
      const doc = meetingDocument("https://anveio.example.test", "/calendar/i/" + alias.id, listed);
      expect(doc.body).toContain("South studio");
      expect(doc.body).toContain("attendeePhone");
      const publicData = JSON.stringify([
        listed,
        doc,
        await ok("public/anveio"),
        await ok("public/anveio/design-review"),
      ]);
      expect(publicData).not.toMatch(/hidden11|Room 109|south door/);
      const data = { privateLinkId: alias.id, attendee: person, start: first };
      expect((await call("bookings", "POST", data)).status).toBe(422);
      for (const bad of [
        { type: "link", index: 2 },
        { type: "custom", index: 5 },
        { type: "link", link: "https://else.example.test/" },
        { type: "phone" },
        { type: "attendeePhone", phone: "12" },
        { type: "attendeePhone" },
      ])
        expect((await call("bookings", "POST", { ...data, location: bad })).status).toBe(422);
      const b = await post("bookings", { ...data, location: { type: "custom", index: 1 } });
      expect(b.status).toBe("pending");
      expect(b.location).toBe("South studio");
      expect((await ok("!bookings/" + b.uid)).location).toBe(room);
      expect(JSON.stringify([b, await get(b), calendarFile(b)])).not.toMatch(
        /Room 109|south door|hidden11/,
      );
      await ok("!event-types/" + e.id, "PATCH", {
        locations: [],
        location: "Outside lobby",
        hideLocation: false,
      });
      expect((await get(b)).location).toBe("South studio");
      await post("!bookings/" + b.uid + "/confirm", {});
      const confirmed = await get(b);
      expect(confirmed.location).toBe(room);
      expect(confirmed.calendarTitle).toContain(room);
      expect(JSON.stringify(confirmed)).not.toMatch(/hidden11|Outside lobby|Public park/);
      const move = await ok("guest/options", "GET", undefined, actor(b));
      expect(move.location).toBe(room);
      expect(move).not.toHaveProperty("locationOptions");
      await ok("!bookings/" + b.uid + "/cancel", "POST", {});
      expect(JSON.stringify(await get(b))).not.toMatch(/Room 109|south door/);
    });
    it("retains plain single-location privacy after the parent switches to a public location", async () => {
      const e = await reusable({
        location: room,
        hideLocation: true,
        confirmationPolicy: approval,
      });
      const b = await post("bookings", booking(e.id));
      expect(b.location).toBe("Provided after confirmation");
      await ok("!event-types/" + e.id, "PATCH", { location: "New office", hideLocation: false });
      expect(JSON.stringify(await get(b))).not.toContain(room);
      expect((await ok("!bookings/" + b.uid)).location).toBe(room);
    });
    it("rejects ambiguous, mixed or invalid public options before changing a link", async () => {
      for (const bad of [
        { locations: choices, location: room },
        {
          locations: [
            { type: "address", address: room },
            { type: "address", address: "Other" },
          ],
        },
        {
          locations: [
            { type: "custom", location: room, label: "Hidden" },
            { type: "custom", location: "Other", label: " hidden " },
          ],
        },
        { locations: [{ type: "link", link: "http://example.test" }] },
        { locations: [{ type: "link", link: "https://user:pass@example.test/" }] },
        { locations: [{ type: "link", link: "javascript:bad" }] },
        { locations: [{ type: "phone", phone: "1234" }] },
        { locations: [{ type: "attendeePhone", phone: "+14155550100" }] },
        { locations: [{ type: "custom", location: room, label: room }] },
        { locations: [{ type: "custom", location: "before\nafter" }] },
        {
          locations: Array.from({ length: 7 }, (_, i) => ({
            type: "custom",
            location: "x" + i,
            label: "y" + i,
          })),
        },
        { locations: choices, seats: { seatsPerTimeSlot: 2 } },
      ])
        expect((await call("!event-types", "POST", { ...event, ...bad })).status).toBe(422);
      const e = await reusable({ location: "Office" });
      expect(
        (await call("bookings", "POST", { ...booking(e.id), location: { type: "address" } }))
          .status,
      ).toBe(422);
    });
    it("requires the right guest detail and keeps a selected location through a move", async () => {
      const locations = [
        { type: "attendeePhone" },
        { type: "attendeeAddress" },
        { type: "attendeeDefined" },
        { type: "phone", phone: "+12025550101" },
      ];
      const e = await reusable({ locations });
      const samples = [
        [{ type: "attendeePhone", phone: "+12025550100" }, "+12025550100"],
        [{ type: "attendeeAddress", address: "Guest address" }, "Guest address"],
        [{ type: "attendeeDefined", location: "Outside the cafe" }, "Outside the cafe"],
        [{ type: "phone" }, "+12025550101"],
      ];
      for (const [location, value] of samples) {
        const b = await post("bookings", { ...booking(e.id), location });
        expect(b.location).toBe(value);
        expect((await ok("guest/reschedule", "POST", { start: next }, actor(b))).location).toBe(
          value,
        );
        await ok("guest/cancel", "POST", {}, actor(b));
      }
      const one = await reusable({ slug: "guest-defined", locations: [locations[1]] });
      expect((await call("bookings", "POST", booking(one.id))).status).toBe(422);
    });
    it("keeps duplicate types unambiguous across stale offers and released alternatives", async () => {
      const locations = [
        choices[1],
        { type: "custom", location: "Room 210", label: "North studio" },
      ];
      const e = await makeInvite({ locations });
      const body = booking(e.id);
      expect(
        (await call("bookings", "POST", { ...body, location: { type: "custom" } })).status,
      ).toBe(422);
      expect(
        (await call("bookings", "POST", { ...body, location: { type: "custom", index: 1 } }))
          .status,
      ).toBe(409);
      const pick = { type: "custom", index: 1, version: e.version };
      const held = await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
      await ok("!invites/" + e.id, "PATCH", { holdOptions: false });
      expect((await call("bookings", "POST", { ...body, location: pick })).status).toBe(409);
      const key = { "idempotency-key": crypto.randomUUID() };
      const request = { ...body, reservationUid: held.uid, location: pick };
      const saved = await post("bookings", request, key);
      expect(saved.location).toBe("Room 210");
      expect((await post("bookings", request, key)).uid).toBe(saved.uid);
      expect(
        (await call("bookings", "POST", { ...request, location: { ...pick, index: 0 } }, key))
          .status,
      ).toBe(409);
      expect(JSON.stringify(await ok("!workspace?view=composer&template=" + e.id))).not.toMatch(
        /Room 210|South studio|North studio/,
      );
    });
    it("supports one private option without an extra answer, protects a proposal and keeps the host choice", async () => {
      const e = await reusable({ locations: [choices[0]], bookingProposalCount: 2 });
      const receipt = await post("proposals", {
        eventTypeId: e.id,
        attendee: person,
        starts: [first, next],
      });
      expect(receipt.location).toBe("Online");
      expect(JSON.stringify(receipt)).not.toContain("hidden11");
      const review = (await ok("!workspace")).proposals[0];
      expect(review.location).toBe(link);
      const b = await post("!proposals/" + review.id + "/confirm", { start: next });
      expect(b.location).toBe(link);
      expect((await get(b)).location).toBe(link);
    });
    it("keeps booking edits private before approval, checks versions and refreshes the guest receipt", async () => {
      const e = await makeInvite({
        location: "Public lobby",
        confirmationPolicy: approval,
        customName: "{Location}",
      });
      const b = await post("bookings", booking(e.id));
      expect(b.location).toBe("Public lobby");
      const path = "!bookings/" + b.uid + "/location",
        match = { "If-Match": String(b.version) };
      const patch = { location: { type: "link", link }, notifyHosts: false };
      expect((await call(path.slice(1), "PATCH", patch, actor(b))).status).toBe(401);
      const updated = await ok(path, "PATCH", patch, match);
      expect(updated.location).toBe(link);
      expect((await call(path, "PATCH", { location: room }, match)).status).toBe(412);
      const pending = await get(b);
      expect(pending.location).toBe("Provided after confirmation");
      expect(JSON.stringify([pending, calendarFile(pending)])).not.toContain("hidden11");
      await post("!bookings/" + b.uid + "/confirm", {});
      expect((await get(b)).location).toBe(link);
      expect((await ok("!invites/" + e.id)).location).toBe("Public lobby");
      for (const [type, key, value] of [
        ["attendeeAddress", "address", "Cafe"],
        ["address", "address", room],
        ["custom", "location", "Picnic table"],
        ["attendeeDefined", "location", "By the gate"],
        ["phone", "phone", "+12025550101"],
        ["attendeePhone", "phone", "+12025550102"],
      ]) {
        await ok(path, "PATCH", { location: { type, [key]: value } });
        expect((await get(b)).location).toBe(value);
      }
      await ok(path, "PATCH", { location: "" });
      expect((await get(b)).location).toBe("");
      await ok(path, "PATCH", { location: room });
      await post("!bookings/" + b.uid + "/cancel", {});
      expect(JSON.stringify(await get(b))).not.toContain(room);
    });
    it("rejects invalid booking locations and unsupported requests without mutating a booking", async () => {
      const e = await reusable({ location: "Lobby" }),
        b = await post("bookings", booking(e.id));
      const path = "!bookings/" + b.uid + "/location";
      for (const data of [
        { location: "line\nnext" },
        { location: "a\0b" },
        { location: { type: "integration", integration: "zoom" } },
        { location: { type: "address", address: " " } },
        { location: { type: "phone", phone: "12" } },
        { location: { type: "link", link: "http://plain.example.test" } },
        { location: { type: "link", link: "https://private@host.example.test" } },
        { location: { type: "link", link, index: 0 } },
        { location: "Office", notifyHosts: true },
      ])
        expect((await call(path, "PATCH", data)).status).toBe(422);
      expect(await get(b)).toEqual(b);
    });
    it("lets the organizer mask even a normally visible choice and exposes only the selected one", async () => {
      const e = await makeInvite({ locations: choices, hideLocation: true });
      const listing = await ok("i/" + e.id);
      expect(JSON.stringify(listing)).not.toContain("Public park");
      expect(listing.locationOptions[2]).toMatchObject({ label: "In person", hidden: true });
      const saved = await post("bookings", { ...booking(e.id), location: { type: "address" } });
      expect(saved.location).toBe("Public park");
      expect(JSON.stringify(saved)).not.toMatch(/hidden11|Room 109/);
    });
  });
}
