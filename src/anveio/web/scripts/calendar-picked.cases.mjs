import { describe, it, expect } from "vitest";
import { invitationDraft } from "../src/calendar/emailDraft";
import { suggestions } from "../src/calendar/emailSuggestions";
export default function pickedCases({ ok, post, call, event, first, next, person, booking }) {
  it("escapes rich email previews and keeps the two sides of a clock change distinct", () => {
    const input = {
      title: 'Intro <img src=x> & "Friends"',
      zone: "America/Los_Angeles",
      url: "https://anveio.com/calendar/p/demo/intro?hidden=1#receipt",
      duration: 15,
      h24: false,
      limited: false,
      starts: ["2027-11-07T08:30:00.000Z", "2027-11-07T09:30:00.000Z"],
    };
    const email = suggestions(input);
    expect(email.html).toContain("&lt;img");
    expect(email.html).not.toMatch(/<img|#receipt|hidden=1/);
    expect(email.days).toHaveLength(1);
    expect(email.days[0].links.map((l) => l.label)).toEqual(["1:30am PDT", "1:30am PST"]);
    const query = new URL(email.days[0].links[0].href).searchParams;
    expect(query.get("slot")).toEqual(input.starts[0]);
    expect(query.get("date")).toBe("2027-11-07");
    expect(email.text).toContain("See all available times");
    expect(() => suggestions({ ...input, url: "javascript:void(0)" })).toThrow();
  });
  it("exports an address-free MIME draft with a folded Unicode subject and the same public choices", () => {
    const title = "Design 🌏 🇳🇵 — 東京 café ".repeat(5) + "\nBcc: nobody@example.test";
    const email = suggestions({
      title,
      url: "https://anveio.com/calendar/i/abc?token=example#private",
      zone: "Asia/Kathmandu",
      starts: [first, next],
      limited: true,
      duration: 45,
      h24: true,
    });
    const eml = invitationDraft(email);
    const [head] = eml.split("\r\n\r\n");
    expect(head).toContain("X-Unsent: 1");
    expect(head).not.toMatch(/^(?:To|From|Bcc|Cc|Reply-To|Sender):/im);
    expect(eml.split("\r\n").every((l) => l.length <= 76)).toBe(true);
    expect(eml.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    const decode = (str) => Buffer.from(str, "base64").toString("utf8");
    const subject = [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)]
      .map((m) => decode(m[1]))
      .join("");
    expect(subject).toBe(("Choose a time for " + title).replace(/\s+/g, " "));
    const parts = eml
      .split(/Content-Transfer-Encoding: base64\r\n\r\n/g)
      .slice(1)
      .map((r) => decode(r.split("\r\n--")[0]));
    expect(parts).toHaveLength(2);
    expect(parts[0].replaceAll("\r\n", "\n")).toBe(email.text);
    expect(parts[1]).toContain(email.html.replaceAll("\n", "\r\n"));
    expect(parts.join(" ")).not.toMatch(/token=example|#private|\/invitation\//);
  });
  const third = "2027-01-06T16:00:00.000Z";
  const timeOptions = { starts: [next, first], lengthInMinutes: 45 };
  describe("hand-picked times on a reusable link", () => {
    it("enforces starts, length, approval and one use without consuming the parent", async () => {
      const e = await post("!event-types", {
        ...event,
        slotInterval: 15,
        lengthInMinutesOptions: [45],
        confirmationPolicy: { type: "always" },
      });
      const p = "!event-types/" + e.id + "/private-links";
      const link = await post(p, { timeOptions });
      const info = await ok("i/" + link.id);
      expect(info).toMatchObject({
        id: link.id,
        lengthInMinutes: 45,
        lengthInMinutesOptions: [],
        oneOff: true,
        username: "",
        slug: "",
      });
      expect(JSON.stringify(info)).not.toContain(e.id);
      expect(info.options.map((x) => x.start)).toEqual([first, next]);
      const slots = "slots?privateLinkId=" + link.id + "&format=range";
      expect(
        Object.values(await ok(slots))
          .flat()
          .map((x) => x.start),
      ).toEqual([first, next]);
      const picked = { attendee: person, privateLinkId: link.id, start: first };
      expect((await call("bookings", "POST", { ...picked, start: third })).status).toBe(409);
      expect((await call("bookings", "POST", { ...picked, lengthInMinutes: 30 })).status).toBe(422);
      expect(
        (await call("slots/reservations", "POST", { privateLinkId: link.id, slotStart: third }))
          .status,
      ).toBe(409);
      const b = await post("bookings", picked);
      expect(b.status).toBe("pending");
      expect(b.lengthInMinutes).toBe(45);
      expect(b.timeOptions).toBeUndefined();
      expect(b.eventTypeId).toBe(link.id);
      expect((await call("bookings", "POST", { ...picked, start: next })).status).toBe(410);
      expect((await call(p + "/" + link.id, "PATCH", { maxUsageCount: 3 })).status).toBe(409);
      const guest = { "x-anveio-booking": b.receiptId };
      await ok(p + "/" + link.id, "DELETE");
      expect((await ok("guest/options", "GET", undefined, guest)).oneOff).toBe(true);
      expect(
        Object.values(await ok(slots, "GET", undefined, guest))
          .flat()
          .map((x) => x.start),
      ).toEqual([first, next]);
      expect((await call("guest/reschedule", "POST", { start: third }, guest)).status).toBe(409);
      expect((await post("guest/reschedule", { start: next }, guest)).start).toBe(next);
      expect((await post("bookings", booking(e.id, third))).start).toBe(third);
    });
    it("rechecks parent availability, link changes and the first-only policy", async () => {
      const e = await post("!event-types", {
        ...event,
        slotInterval: 15,
        lengthInMinutesOptions: [45],
      });
      const path = "!event-types/" + e.id;
      const aliases = path + "/private-links";
      expect((await call(aliases, "POST", { maxUsageCount: 2, timeOptions })).status).toBe(422);
      expect(
        (await call(aliases, "POST", { timeOptions: { ...timeOptions, starts: [first, first] } }))
          .status,
      ).toBe(422);
      const l = await post(aliases, { timeOptions });
      const read = () => ok("i/" + l.id);
      await post("!busy", { start: first, end: "2027-01-04T18:00:00.000Z" });
      expect((await read()).options.map((t) => t.start)).toEqual([next]);
      await ok(path, "PATCH", { onlyShowFirstAvailableSlot: true });
      expect((await read()).options).toEqual([]);
      expect(
        (await call("bookings", "POST", { privateLinkId: l.id, start: next, attendee: person }))
          .status,
      ).toBe(409);
      await ok(path, "PATCH", { lengthInMinutesOptions: [] });
      expect((await call("i/" + l.id)).status).toBe(410);
    });
  });
}
