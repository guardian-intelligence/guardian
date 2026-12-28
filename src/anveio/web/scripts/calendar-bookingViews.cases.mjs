import { guestTime } from "../src/calendar/GuestTime";
import { describe, expect, it } from "vitest";
import { presets } from "../src/calendar/viewModel";

export default function bookingViewsCases({
  ok,
  post,
  call,
  booking,
  makeInvite,
  event,
  first,
  next,
  person,
  setNow,
}) {
  const path = "!workspace/bookings";
  const get = (opts = {}) => post(path, { view: "list", ...opts });
  const index = () => ok("!workspace?view=bookings");
  const grid = (opts = {}) => get({ view: "calendar", date: "2027-01-04", span: "Day", ...opts });
  const create = async (start = first, title = "Private appointment", name = "Alix") => {
    const invite = await makeInvite({
      title,
      options: [start],
      location: "Hidden office",
      description: "Private agenda",
    });
    const b = await post("bookings", {
      ...booking(invite.id, start),
      attendee: { ...person, name },
      notes: "Guest memo",
    });
    await post("!bookings/" + b.uid + "/note", { note: "Review copy" });
    return b;
  };
  describe("Booking workspace", () => {
    it("explains both guest dates across midnight and a repeated hour without duplicating the same zone", () => {
      const span = { start: "2027-01-04T18:05:00Z", end: "2027-01-04T18:35:00Z" };
      expect(guestTime(span, "UTC", "UTC", false)).toBe("");
      const local = guestTime(span, "Asia/Kathmandu", "UTC", true);
      expect(local).toContain("January 4, 2027");
      expect(local).toContain("23:50");
      expect(local).toContain("January 5, 2027");
      expect(local).toContain("00:20");
      const fold = guestTime(
        { start: "2027-11-07T08:45:00Z", end: "2027-11-07T09:15:00Z" },
        "America/Los_Angeles",
        "UTC",
        false,
      );
      expect(fold).toContain("Clocks move back 1 hour");
      expect(fold).toContain("1:45am");
      expect(fold).toContain("1:15am");
    });
    it("keeps receipts, unrelated answers, locations, addresses and notes out of both working views", async () => {
      const b = await create();
      const other = await makeInvite({
        options: [next],
        title: "Another invitation",
        location: "Do not publish",
      });
      const meta = await index();
      expect(meta.events).toHaveLength(2);
      expect(meta.invites).toMatchObject([{ id: other.id, options: [next] }]);
      const rows = await get();
      expect(rows).toMatchObject({
        total: 1,
        page: 1,
        pageSize: 10,
        bookings: [{ uid: b.uid, name: "Alix", guestTimeZone: person.timeZone }],
      });
      const day = await grid();
      expect(day.bookings).toMatchObject([
        { uid: b.uid, attendee: { name: "Alix" }, multi: false },
      ]);
      expect(day.links.map((e) => e.id)).toEqual([b.eventTypeId]);
      expect(JSON.stringify(meta)).not.toContain(b.uid);
      for (const text of [
        "Review copy",
        "Guest memo",
        "Hidden office",
        "Private agenda",
        "Do not publish",
        b.receiptId,
        "guest@example.test",
        "bookingFieldsResponses",
        "history",
        "privateLinkId",
      ]) {
        expect(JSON.stringify([rows, day, meta])).not.toContain(text);
      }
      expect(JSON.stringify(await get({ searchTerm: "guest@example.test" }))).not.toContain(
        "guest@example.test",
      );
      const selected = await get({
        columnVisibility: { location: true, attendeeEmail: true, hosts: true },
      });
      expect(selected.bookings[0]).toMatchObject({
        location: "Hidden office",
        contact: "guest@example.test",
        hostNames: ["Anveio"],
      });
      expect((await ok("!workspace?view=appointment&uid=" + b.uid)).booking.privateNote).toBe(
        "Review copy",
      );
    });
    it("uses the saved filters before paging and exports every matching booking only on demand", async () => {
      const starts = Array.from({ length: 12 }, (_, i) =>
        new Date(Date.parse(first) + i * 3600000).toISOString(),
      );
      const meetings = [];
      for (const [i, t] of starts.entries())
        meetings.push(
          await create(
            t,
            i === 1 ? '=formula, "quoted"' : "Review " + i,
            i === 3 ? "Other" : "Sample",
          ),
        );
      const filters = {
        ...presets("Upcoming"),
        searchTerm: "Sample",
        pageSize: 5,
        sorting: [{ id: "startTime", direction: "desc" }],
      };
      const one = await get(filters);
      expect(one).toMatchObject({ total: 11, pageSize: 5, page: 1 });
      expect(one.bookings.map((b) => b.start)).toEqual(starts.slice(-5).reverse());
      const two = await get({ ...filters, page: 2 });
      const three = await get({ ...filters, page: 400 });
      expect(three.page).toBe(3);
      expect([...one.bookings, ...two.bookings, ...three.bookings].map((b) => b.uid)).toEqual(
        meetings
          .filter((_, i) => i !== 3)
          .reverse()
          .map((b) => b.uid),
      );
      const exported = await get({ ...filters, page: 3, download: true });
      expect(exported).toMatchObject({ view: "export", total: 11 });
      expect(exported.csv.split("\r\n")).toHaveLength(12);
      expect(exported.csv).toContain('"\'=formula, ""quoted"""');
      expect(exported.csv).not.toContain("Other");
      expect(exported.csv).not.toContain(meetings[2].receiptId);
      expect(exported.csv).not.toContain("Review copy");
      expect(await get({ ...filters, searchTerm: "Nobody" })).toMatchObject({
        total: 0,
        bookings: [],
        page: 1,
      });
      setNow(meetings[1].end);
      expect((await get(presets("Past"))).bookings.map((b) => b.uid)).toEqual([
        meetings[1].uid,
        meetings[0].uid,
      ]);
    });
    it("includes a midnight crossing on both days in the owner zone and once in a whole-week export", async () => {
      const b = await create("2027-01-05T07:45:00.000Z");
      await ok("!me", "PATCH", { timeZone: "America/Los_Angeles", weekStart: "Monday" });
      const a = await grid(),
        c = await grid({ date: "2027-01-05" });
      expect(a.bookings).toHaveLength(1);
      expect(a.bookings).toEqual(c.bookings);
      expect((await grid({ date: "2027-01-06" })).bookings).toHaveLength(0);
      expect((await grid({ span: "Week", download: true })).total).toBe(1);
      expect((await grid({ link: crypto.randomUUID() })).bookings).toHaveLength(0);
      expect((await grid({ span: "Month", link: b.eventTypeId })).bookings).toHaveLength(1);
      await post("!bookings/" + b.uid + "/cancel", {});
      expect((await grid()).bookings).toHaveLength(0);
      expect((await grid({ cancelled: true })).bookings).toMatchObject([
        { uid: b.uid, status: "cancelled" },
      ]);
    });
    it("excludes closed proposals and keeps contact details and answers behind a deliberate review", async () => {
      const e = await post("!event-types", { ...event, bookingProposalCount: 2 });
      const proposal = await post("proposals", {
        eventTypeId: e.id,
        starts: [first, next],
        attendee: person,
        notes: "Only on review",
      });
      const summary = await index();
      expect(summary).toMatchObject({ proposals: [{ available: 2, total: 2, name: person.name }] });
      for (const text of [proposal.receiptId, "Only on review", "guest@example.test"])
        expect(JSON.stringify(summary)).not.toContain(text);
      const link = "!proposals/" + summary.proposals[0].id;
      expect((await ok(link)).notes).toBe("Only on review");
      await post(link + "/reject", { reason: "Unavailable" });
      expect((await index()).proposals).toEqual([]);
    });
    it("requires the owner and rejects malformed or URL-based queries without changing the calendar", async () => {
      const b = await create();
      const before = await ok("!workspace/revision");
      for (const data of [
        { view: "list" },
        { view: "list", download: true },
        { view: "calendar", date: "2027-01-04", span: "Day" },
      ])
        expect((await call("workspace/bookings", "POST", data)).status).toBe(401);
      expect((await call("workspace?view=bookings")).status).toBe(401);
      expect((await call("!workspace?view=bookings&uid=" + b.uid)).status).toBe(422);
      expect((await call(path + "?searchTerm=demo", "POST", { view: "list" })).status).toBe(422);
      for (const data of [
        {},
        { view: "list", page: 0 },
        { view: "list", pageSize: 251 },
        { view: "list", searchTerm: "x".repeat(256) },
        { view: "list", export: true },
        { view: "calendar", date: "2027-02-29", span: "Day" },
        { view: "calendar", date: "2027-01-01", span: "Year" },
        {
          view: "list",
          filters: [
            {
              id: "startTime",
              type: "dateRange",
              value: { startDate: "2027-01-02", endDate: "2027-01-01" },
            },
          ],
        },
      ])
        expect((await call(path, "POST", data)).status).toBe(422);
      await get();
      await grid();
      await get({ download: true });
      expect(await ok("!workspace/revision")).toBe(before);
    });
  });
}
