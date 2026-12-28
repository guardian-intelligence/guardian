import { describe, it, expect } from "vitest";
import { clipText, initial } from "../src/calendar/clipText";
import { getPrefills } from "../src/calendar/formPrefill";
import { calendarFile, calendarLinks, csv } from "../src/calendar/ical";
export default function templatesCases({ call, ok, post, event, booking, first, next, person }) {
  const defaults = "!organizations/local/calendar-invites";
  const hostFile = async (b) =>
    decodeURIComponent((await ok("!bookings/" + b.uid + "/calendar-links")).ics).replaceAll(
      "\r\n ",
      "",
    );
  const custom = (template) => ({ mode: "custom", template });
  const note = {
    privateNoteEnabled: true,
    privateNoteTemplate: "Prepare for {Scheduler first name} in {Location}. {role} {NOTES}",
  };
  const field = { label: "Position", slug: "role", type: "text" };
  const invite = (options) => post("!event-types", { ...event, ...options });
  const link = async (options) =>
    invite({ bookingFields: [field], location: "Room 12", ...options });
  const withAnswers = (e) => ({
    ...booking(e.id),
    notes: "Orange note",
    bookingFieldsResponses: { role: "Writer" },
  });
  describe("calendar privacy and templates", () => {
    it("keeps complete graphemes when shortening prefills and initials", () => {
      for (const glyph of ["শো", "🇳🇵", "👋🏽", "👩🏽‍💻", "e\u0301", "か\u3099", "❤️", "𠮷"]) {
        const value = glyph + "more";
        expect(initial(value)).toBe(glyph);
        expect(clipText(value, glyph.length)).toBe(glyph);
        for (let n = 1; n < glyph.length; n++) {
          const name = "a".repeat(120 - n);
          const notes = "x".repeat(2000 - n);
          expect(clipText(value, n)).toBe("");
          expect(
            getPrefills([], new URLSearchParams({ name: name + value, notes: notes + value })),
          ).toMatchObject({ name, notes });
        }
      }
    });
    it("keeps a receipt usable when a pictograph straddles the calendar title and description limits", async () => {
      await ok(defaults, "PATCH", {
        host: custom("Meet with {Scheduler}"),
        guest: custom("X".repeat(36) + "{NOTES}".repeat(5)),
      });
      const e = await link({ customName: "Y".repeat(439) + "{Scheduler}" });
      const name = "A".repeat(60) + "🌿";
      const notes = "z".repeat(1591) + "📆";
      const b = await post("bookings", { ...withAnswers(e), attendee: { ...person, name }, notes });
      const urls = calendarLinks({ ...b, title: b.calendarTitle });
      const expected = "Y".repeat(439) + "A".repeat(60);
      const details = "X".repeat(36) + notes.repeat(4) + "z".repeat(1591);
      expect(b.calendarTitle).toBe(expected);
      expect(b.description).toBe(details);
      for (const file of [
        await hostFile(b),
        decodeURIComponent(urls.ics).replaceAll("\r\n ", ""),
      ]) {
        expect(file).toContain("SUMMARY:" + expected + "\r\n");
        expect(file).not.toMatch(/[\ud800-\udfff\uFFFD]/u);
        expect(file).not.toContain(b.receiptId);
      }
      expect(new URL(urls.google).searchParams.get("details")).toBe(details);
    });
    it("handles legacy text with an incomplete pair or a nonprinting character during export", async () => {
      const e = await link({});
      const b = await post("bookings", withAnswers(e));
      const title = "Agenda 🌿\ud800\tMarch\u0007";
      const text = decodeURIComponent(calendarLinks({ ...b, title }).ics);
      expect(text).toContain("SUMMARY:Agenda 🌿\uFFFD\tMarch ");
      expect(encodeURIComponent(csv([[title]]))).toContain("%EF%BF%BD");
    });
    it("rejects incomplete Unicode in a guest request before accepting the link", async () => {
      const e = await link({});
      for (const bad of ["\ud800", "\udc00"]) {
        expect(
          (await call("bookings", "POST", { ...withAnswers(e), notes: "Hello " + bad })).status,
        ).toBe(400);
      }
      const good = await post("bookings", { ...withAnswers(e), notes: "Hello 👋🏽" });
      expect(good.description).toContain("Hello 👋🏽");
    });
    it("inherits each workspace default separately, strips HTML and supports standard and version checks", async () => {
      expect((await call(defaults.slice(1))).status).toBe(401);
      expect((await call("!organizations/other/calendar-invites")).status).toBe(404);
      const cfg = {
        host: custom("Only the host sees this · {Position}"),
        guest: custom("<b>Hi</b> {Scheduler first name}, {Link title} · {LOCATION}"),
      };
      const saved = await ok(defaults, "PATCH", cfg, { "if-match": "0" });
      expect(saved.version).toBe(1);
      expect(saved.guest.template).toBe("Hi {Scheduler first name}, {Link title} · {LOCATION}");
      expect((await ok(defaults)).host).toEqual(cfg.host);
      expect((await call(defaults, "PATCH", cfg, { "if-match": "0" })).status).toBe(412);
      expect((await call(defaults, "PATCH", { guest: { mode: "standard" } })).status).toBe(422);
      const e = await link({ description: "Meeting details" });
      const b = await post("bookings", withAnswers(e));
      expect(b.description).toBe("Hi Alex, Design review · Room 12");
      expect(await hostFile(b)).toContain("Only the host sees this · Writer");
      expect(JSON.stringify(b)).not.toContain("Only the host sees");
      const path = "!event-types/" + e.id + "/calendar-invites";
      await ok(path, "PATCH", { guest: { mode: "standard" } });
      expect(
        (await ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId })).description,
      ).toContain("Meeting details");
      for (const variable of ["MANAGE_LINK", "cancel_url", "Reschedule URL"]) {
        expect((await call(path, "PATCH", { guest: custom("{" + variable + "}") })).status).toBe(
          422,
        );
      }
      await ok(path, "PATCH", { guest: custom("x".repeat(5000)) });
      expect((await call(path, "PATCH", { guest: custom("x".repeat(5001)) })).status).toBe(422);
    });
    it("keeps private notes on the host copy through a move and cancellation, with no organizer default addresses on the guest receipt", async () => {
      const e = await link({
        ...note,
        defaultGuests: ["bot@example.test", person.email],
        customName: "{Link title} · {Scheduler} · {role}",
        hideCalendarNotes: true,
        hideCalendarAnswers: true,
      });
      const b = await post("bookings", { ...withAnswers(e), guests: ["friend@example.test"] });
      const details = await ok("!bookings/" + b.uid);
      expect(details.guests).toEqual(["friend@example.test", "bot@example.test"]);
      expect(b.guests).toEqual(["friend@example.test"]);
      expect(b.calendarTitle).toContain("Design review · Alex");
      const raw = JSON.stringify([b, await ok("public/anveio/design-review")]);
      for (const phrase of [
        "bot@example.test",
        "Prepare for",
        "calendarPolicy",
        "privateNoteTemplate",
      ])
        expect(raw).not.toContain(phrase);
      const guestFile = calendarFile({ ...b, title: b.calendarTitle });
      for (const phrase of [
        "Writer",
        "Orange note",
        "bot@example.test",
        "Prepare for",
        b.receiptId,
      ])
        expect(guestFile).not.toContain(phrase);
      const file = await hostFile(b);
      expect(file).toContain("Prepare for Alex in Room 12. Writer Orange note");
      expect(file).toContain("CLASS:PRIVATE");
      expect(file).toContain("TRANSP:TRANSPARENT");
      expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(2);
      expect(file).not.toContain(b.receiptId);
      await ok("!bookings/" + b.uid + "/location", "PATCH", { location: "Library" });
      await post("!bookings/" + b.uid + "/reschedule", { start: next });
      await post("!bookings/" + b.uid + "/cancel", {});
      const updated = await hostFile(b);
      expect(updated).toContain("in Library");
      expect(updated.match(/STATUS:CANCELLED/g)).toHaveLength(2);
      expect(updated.match(/DTSTART:20270105T160000Z/g)).toHaveLength(2);
    });
    it("does not leak the location before approval, private templates or notes via compose URLs", async () => {
      const e = await link({
        ...note,
        confirmationPolicy: { type: "always" },
        hideLocation: true,
        privateNoteMode: "separate_events",
        customName: "{Organiser} and {Scheduler} at {Location}",
      });
      const b = await post("bookings", withAnswers(e));
      expect(JSON.stringify(b)).not.toContain("Room 12");
      const urls = await ok("!bookings/" + b.uid + "/calendar-links");
      expect(await hostFile(b)).toContain("Prepare for");
      expect((await hostFile(b)).match(/BEGIN:VEVENT/g)).toHaveLength(1);
      expect(decodeURIComponent(urls.google)).not.toContain("Prepare");
      await post("!bookings/" + b.uid + "/confirm", {});
      expect(
        (await ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId })).calendarTitle,
      ).toBe("Anveio and Alex at Room 12");
    });
    it("assigns individual links to a writable calendar or no calendar without losing conflicts", async () => {
      const c = await post("!calendars", { name: "Bookings", timeZone: "UTC" });
      const dest = (externalId) => ({ integration: "anveio", externalId });
      const e = await link({
        ...note,
        hideCalendarEventDetails: true,
        destinationCalendar: dest(c.id),
      });
      expect((await call("!calendars/anveio/disconnect", "POST", { id: c.id })).status).toBe(409);
      const b = await post("bookings", withAnswers(e));
      const file = (await ok("!calendars/" + c.id + "/export")).ical;
      expect(file).toContain("SUMMARY:Busy");
      for (const word of [
        "Room 12",
        "Writer",
        "Orange note",
        "Prepare",
        "Design review",
        b.receiptId,
      ])
        expect(file).not.toContain(word);
      expect((await ok("!bookings/" + b.uid + "/references"))[0].destinationCalendarId).toBe(c.id);
      await ok("!event-types/" + e.id, "PATCH", { destinationCalendar: dest("none") });
      const second = await post("bookings", booking(e.id, next));
      expect(await ok("!bookings/" + second.uid + "/references")).toEqual([]);
      expect((await ok("!calendars/" + c.id + "/export")).count).toBe(1);
      expect((await ok("!calendars/anveio/export")).count).toBe(0);
      const other = await invite({ slug: "other" });
      expect((await call("bookings", "POST", booking(other.id, next))).status).toBe(409);
      expect(
        (await call("!event-types/" + e.id, "PATCH", { destinationCalendar: dest("missing") }))
          .status,
      ).toBe(422);
    });
    it("limits and normalizes defaults, skips seats and avoids duplicate email addresses", async () => {
      for (const values of [
        [person.email, person.email.toLowerCase()],
        Array.from({ length: 11 }, (_, i) => i + "@example.test"),
      ]) {
        expect(
          (await call("!event-types", "POST", { ...event, defaultGuests: values })).status,
        ).toBe(422);
      }
      const e = await link({ defaultGuests: ["bot@example.test"], seats: { seatsPerTimeSlot: 3 } });
      const b = await post("bookings", booking(e.id, first));
      expect((await ok("!bookings/" + b.uid)).guests).toHaveLength(0);
    });
  });
}
