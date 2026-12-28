import { describe, it, expect } from "vitest";
export default function personalQueryCases({
  ok,
  call,
  post,
  event,
  person,
  advance,
  first,
  next,
  booking,
  makeInvite,
}) {
  const ids = async (path, headers) => (await ok(path, "GET", undefined, headers)).map((x) => x.id);
  const invalid = async (path, headers) =>
    expect((await call(path, "GET", undefined, headers)).status).toBe(422);
  const times = async (path, headers) =>
    Object.values(await ok(path, "GET", undefined, headers))
      .flat()
      .map((x) => x.start);
  const byUid = (b) => "slots?format=range&bookingUidToReschedule=" + b.uid;
  const receipt = (b) => ({ "x-anveio-booking": b.receiptId });
  describe("personal API filters", () => {
    it("matches the exact personal username, orders links without changing link storage and validates new revisions", async () => {
      const original = await post("!event-types", event);
      advance(10);
      const newer = await post("!event-types", { ...event, title: "Studio session" });
      await makeInvite();
      const rev = { "cal-api-version": "2026-06-12" };
      const base = "!event-types?";
      const prior = await ids(base);
      expect(await ids(base + "username=anveio&sortCreatedAt=desc", rev)).toEqual([
        newer.id,
        original.id,
      ]);
      expect(await ids(base + "sortCreatedAt=asc")).toEqual([original.id, newer.id]);
      expect(await ids(base + "username=anveio&eventSlug=" + newer.slug, rev)).toEqual([newer.id]);
      expect(await ids(base + "username=other", rev)).toEqual([]);
      await invalid(base + "eventSlug=" + newer.slug, rev);
      for (const bad of [
        "sortCreatedAt=last",
        "username=x&username=y",
        "usernames=a,b",
        "orgSlug=abc",
        "orgId=2",
      ])
        await invalid(base + bad);
      expect(await ids(base)).toEqual(prior);
    });
    it("sorts inclusive out-of-office dates before paging, with stable secondary ordering", async () => {
      const add = (from, to) => post("!me/ooo", { start: "2027-02-" + from, end: "2027-02-" + to });
      const a = await add("08", "20"),
        b = await add("03", "04"),
        c = await add("08", "09");
      const base = "!me/ooo?";
      const prior = await ids(base);
      expect(await ids(base + "sortStart=asc&sortEnd=desc")).toEqual([b.id, a.id, c.id]);
      expect(await ids(base + "sortStart=desc&sortEnd=asc&take=1&skip=1")).toEqual([a.id]);
      expect(await ids(base + "sortEnd=asc&take=250")).toEqual([b.id, c.id, a.id]);
      expect(await ids(base + "skip=3")).toEqual([]);
      for (const bad of [
        "sortEnd=late",
        "sortStart=desc&sortStart=asc",
        "take=251",
        "take=0",
        "skip=-1",
        "skip=2&skip=1",
        "take=2.5",
        "skip=1e2",
        "skip=",
        "skip=9007199254740992",
      ])
        await invalid(base + bad);
      expect(await ids(base)).toEqual(prior);
    });
    it("removes only the requested limit with null and keeps its siblings", async () => {
      const path = "!me/booking-limits";
      await ok(path, "PATCH", { perWeek: 5, perMonth: 12 });
      expect(await ok(path, "PATCH", { perWeek: null })).toEqual({
        perDay: 0,
        perWeek: 0,
        perMonth: 12,
        perYear: 0,
      });
      expect((await call(path, "PATCH", { perMonth: -1 })).status).toBe(422);
      expect((await ok(path)).perMonth).toBe(12);
    });
    it("searches IANA names and city labels with ranking, an optional limit and a bounded input", async () => {
      const zones = await ok("timezones");
      expect(zones.length).toBeGreaterThan(250);
      expect(await ok("timezones?search=aMERica%2Fnew_YORK&limit=1")).toEqual(["America/New_York"]);
      expect(await ok("timezones?search=NEW+York&format=cities")).toEqual([
        { city: "New York", timezone: "America/New_York" },
      ]);
      for (const [old, modern] of [
        ["Katmandu", "Asia/Kathmandu"],
        ["Kiev", "Europe/Kyiv"],
        ["Asia/Calcutta", "Asia/Kolkata"],
        ["Godthab", "America/Nuuk"],
        ["America/Indianapolis", "America/Indiana/Indianapolis"],
      ]) {
        expect(await ok("timezones?search=" + old)).toEqual([modern]);
        expect(await ok("timezones?search=" + modern)).toEqual([modern]);
        expect(zones).toContain(modern);
      }
      expect(await ok("timezones?search=not-a-location")).toEqual([]);
      expect(await ok("timezones?search=Europe&limit=3")).toHaveLength(3);
      for (const bad of [
        "format=full",
        "limit=0",
        "limit=-1",
        "limit=1.2",
        "limit=251",
        "search=" + "x".repeat(101),
      ])
        await invalid("timezones?" + bad);
    });
  });
  describe("private replacement slot queries", () => {
    it("denies a booking UID alone, retains spent-link privacy and validates every selector", async () => {
      const invite = await makeInvite();
      const b = await post("bookings", booking(invite.id));
      const req = byUid(b);
      const auth = receipt(b);
      expect((await call(req)).status).toBe(401);
      expect((await call(byUid({ uid: crypto.randomUUID() }))).status).toBe(401);
      expect((await call("slots?eventTypeId=" + invite.id)).status).toBe(410);
      expect(await times("!" + req)).toEqual([first, next]);
      expect(await times(req, auth)).toEqual([first, next]);
      expect(await times(req + "&eventTypeId=" + invite.id, auth)).toEqual([first, next]);
      for (const query of [
        "eventTypeId=" + crypto.randomUUID(),
        "eventTypeSlug=other",
        "username=other",
        "privateLinkId=" + invite.id,
        "bookingUidToReschedule=" + b.uid,
      ])
        await invalid(req + "&" + query, auth);
      expect(
        (await call(req, "GET", undefined, { ...auth, "If-Match": String(b.version + 1) })).status,
      ).toBe(412);
      expect(
        (await call(req, "GET", undefined, receipt({ receiptId: crypto.randomUUID() }))).status,
      ).toBe(404);
      expect((await call(byUid({ uid: crypto.randomUUID() }), "GET", undefined, auth)).status).toBe(
        404,
      );
      expect((await call("i/" + invite.id)).status).toBe(410);
    });
    it("keeps a receipt confined to a private alias even on an organizer browser", async () => {
      const e = await post("!event-types", event);
      const alias = await post("!event-types/" + e.id + "/private-links", {
        maxUsageCount: 1,
        timeOptions: { starts: [first, next], lengthInMinutes: 30 },
      });
      const b = await post("bookings", { start: first, attendee: person, privateLinkId: alias.id });
      const q = byUid(b) + "&start=2027-01-04&end=2027-01-05";
      expect(await times(q + "&privateLinkId=" + alias.id, receipt(b))).toEqual([first, next]);
      expect(await times("!" + q, receipt(b))).toEqual([first, next]);
      expect((await times("!" + q)).length).toBeGreaterThan(2);
      expect((await call("slots?privateLinkId=" + alias.id)).status).toBe(410);
    });
    it("keeps a guest lock effective without blocking organizer rescheduling and closes both after cancellation", async () => {
      const invite = await makeInvite({ disableRescheduling: true });
      const b = await post("bookings", booking(invite.id));
      expect((await call(byUid(b), "GET", undefined, receipt(b))).status).toBe(403);
      expect(await times("!" + byUid(b))).toEqual([first, next]);
      await post("!bookings/" + b.uid + "/cancel", {});
      expect((await call("!" + byUid(b))).status).toBe(410);
    });
  });
}
