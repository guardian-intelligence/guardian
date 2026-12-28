import { describe, it, expect } from "vitest";
import ICAL from "ical.js";
import { bookingUpdate } from "../src/calendar/bookingUpdate";
import { messageDraft } from "../src/calendar/emailDraft";

const site = "https://anveio.com";
const all = { receipt: true, place: true, attachment: true };
const none = { receipt: false, place: false, attachment: false };
const file = (msg) => {
  const mime = messageDraft(msg);
  const top = mime.split("\r\n\r\n")[0];
  expect(top).toContain("X-Unsent: 1");
  expect(top).not.toMatch(/^(?:To|Cc|Bcc|From|Sender|Reply-To|Return-Path|Date):/im);
  expect(mime.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  expect(mime.split("\r\n").every((s) => s.length <= 76)).toBe(true);
  const parts = mime
    .split("Content-Transfer-Encoding: base64\r\n\r\n")
    .slice(1)
    .map((p) => Buffer.from(p.split("\r\n--")[0], "base64").toString("utf8"));
  expect(parts[0].replaceAll("\r\n", "\n")).toBe(msg.text);
  expect(parts[1].replaceAll("\r\n", "\n")).toContain(msg.html);
  expect(parts[2]).toBe(msg.attachment);
  expect(parts).toHaveLength(msg.attachment ? 3 : 2);
  if (msg.attachment) {
    expect(top).toContain("multipart/mixed");
    expect(mime).toContain('Content-Disposition: attachment; filename="anveio.ics"');
    expect(parts[2]).not.toMatch(/(?:METHOD|ATTENDEE|ORGANIZER|VALARM|URL):|booking#|mailto:/i);
    return new ICAL.Component(ICAL.parse(parts[2])).getFirstSubcomponent("vevent");
  }
  expect(top).toContain("multipart/alternative");
};
export default function updatesCases({ post, ok, makeInvite, booking, first, next }) {
  const create = async (config = {}) => {
    const e = await makeInvite({
      title: "Meeting 🎨 <video> & ‘review’",
      location: "https://example.test/restricted",
      hideLocation: true,
      allowGuests: true,
      ...config,
    });
    const row = await post("bookings", {
      ...booking(e.id),
      notes: "Personal answer",
      guests: ["other@example.test"],
    });
    const p = "!bookings/" + row.uid;
    await post(p + "/note", { note: "Do not distribute" });
    return { p, b: await ok(p) };
  };
  describe("guest update drafts", () => {
    it("starts without contact fields, private links, URL, form data or an attachment", async () => {
      const { b } = await create();
      const msg = bookingUpdate(b, none, site);
      expect(msg.subject).toContain("Meeting confirmed");
      expect(msg.text).toContain("Asia/Kathmandu");
      expect(msg.html).toContain("&lt;video&gt; &amp;");
      expect(msg.html).not.toContain("<video>");
      expect(JSON.stringify(msg)).not.toMatch(
        /@example|restricted|Personal answer|Do not distribute|booking#|metadata|@anveio.com|anveio.ics/i,
      );
      expect(JSON.stringify(msg)).not.toContain(b.receiptId);
      expect(msg.attachment).toBeUndefined();
      file(msg);
    });
    it("uses the guest zone, guest-safe attachment and explicit optional details", async () => {
      const { b, p } = await create();
      const msg = bookingUpdate(b, { ...all, note: "Bring <sketches>\r\n🌍" }, site);
      expect(msg.html).toContain("Bring &lt;sketches&gt;<br>🌍");
      expect(msg.html).not.toContain("<sketches>");
      expect(msg.text).toContain(b.location);
      expect(msg.text).toContain("https://anveio.com/calendar/booking#" + b.receiptId);
      expect(msg.attachment).not.toContain(b.receiptId);
      expect(JSON.stringify(msg)).not.toMatch(/@example|Personal answer|Do not distribute/);
      expect(() => bookingUpdate(b, all, "https://not-anveio.example.test")).toThrow();
      const entry = file(msg);
      expect(entry.getFirstPropertyValue("uid")).toBe(b.uid + "@anveio.com");
      expect(entry.getFirstPropertyValue("class")).toBe("PRIVATE");
      expect(entry.getFirstPropertyValue("location")).toBe(b.location);
      expect(entry.getFirstPropertyValue("dtstart").toJSDate().toISOString()).toBe(first);
      expect(entry.getFirstPropertyValue("status")).toBe("CONFIRMED");
      expect(entry.getFirstPropertyValue("sequence")).toBe(b.version);
      const updated = await ok(p + "/location", "PATCH", { location: "New room" });
      expect(bookingUpdate(updated, none, site).subject).toContain("Meeting details updated");
      const moved = await post(p + "/reschedule", {
        start: next,
        reschedulingReason: "private reason",
      });
      const replacement = bookingUpdate(moved, all, site);
      expect(replacement.subject).toContain("Meeting rescheduled");
      expect(replacement.text).not.toContain("private reason");
      expect(file(replacement).getFirstPropertyValue("dtstart").toJSDate().toISOString()).toBe(
        next,
      );
      const closed = await post(p + "/cancel", { cancellationReason: "staff only" });
      const cancelled = bookingUpdate(closed, all, site);
      expect(cancelled.subject).toContain("Meeting cancelled");
      expect(JSON.stringify(cancelled)).not.toMatch(/booking#|New room|staff only/);
      const final = file(cancelled);
      expect(final.getFirstPropertyValue("status")).toBe("CANCELLED");
      expect(final.getFirstPropertyValue("uid")).toBe(b.uid + "@anveio.com");
      expect(final.getFirstPropertyValue("sequence")).toBeGreaterThan(b.version);
    });
    it("never exposes a hidden event title or location on the calendar export", async () => {
      const { b } = await create({ hideCalendarEventDetails: true });
      const msg = bookingUpdate(b, all, site);
      expect(JSON.stringify(msg)).not.toMatch(/restricted|review|video|🎨/);
      expect(file(msg).getFirstPropertyValue("summary")).toBe("Private meeting");
    });
    it("keeps unconfirmed and declined notices free of calendar attachments and locations", async () => {
      const { b, p } = await create({ confirmationPolicy: { type: "always" } });
      const msg = bookingUpdate(b, all, site);
      expect(msg.subject).toContain("Awaiting confirmation");
      expect(msg.text).toContain("still needs approval");
      expect(msg.attachment).toBeUndefined();
      expect(msg.text).not.toContain(b.location);
      file(msg);
      const declined = bookingUpdate(await post(p + "/decline", { reason: "no room" }), all, site);
      expect(declined.subject).toContain("declined");
      expect(declined.attachment).toBeUndefined();
      expect(JSON.stringify(declined)).not.toMatch(/restricted|booking#|no room/);
      file(declined);
    });
  });
}
