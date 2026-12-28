import { describe, it, expect } from "vitest";
import { filteredBookings } from "../src/calendar/viewModel";
export default function labelsCases({
  ok,
  call,
  post,
  first,
  next,
  event,
  makeInvite,
  person,
  booking,
}) {
  const patch = (uid, tags, version) =>
    ok("!event-types/" + uid, "PATCH", { tags }, { "if-match": String(version) });
  const proof = (b) => ({ "x-anveio-booking": b.receiptId });
  describe("private tags", () => {
    it("searches privately before paging and consistently sorts ties across pages", async () => {
      const path = "!workspace/links";
      const list = (body) => post(path, body);
      expect((await call(path.slice(1), "POST", {})).status).toBe(401);
      for (const query of [
        { page: -1 },
        { page: 0 },
        { page: 1.5 },
        { page: "2" },
        { scope: "details" },
        { search: "a".repeat(201) },
        { tag: "a".repeat(41) },
        { uid: "guest" },
      ])
        expect((await call(path, "POST", query)).status).toBe(422);
      expect((await call(path + "?q=private", "POST", {})).status).toBe(422);
      const invite = await makeInvite({
        options: [first],
        title: "Strategy review",
        tags: ["Café"],
      });
      const created = [];
      for (let i = 0; i < 52; i++) {
        created.push(
          await post("!event-types", {
            ...event,
            title: "Design review " + i,
            slug: "design-" + i,
            enabled: i % 2 === 0,
            tags: [i % 3 ? "Simple" : "Café"],
          }),
        );
      }
      const generic = await list({});
      expect(generic).toEqual(await ok("!workspace?view=links"));
      expect(generic).toMatchObject({ page: 1, pageSize: 25, total: 53, tags: ["Café", "Simple"] });
      const all = [
        ...generic.events,
        ...(await list({ page: 2 })).events,
        ...(await list({ page: 3 })).events,
      ];
      expect(all.map((e) => e.id)).toEqual(
        [invite, ...created].map((e) => e.id).sort((a, b) => a.localeCompare(b)),
      );
      expect((await list({ page: 100 })).events).toEqual(all.slice(50));
      expect(await list({ scope: "open" })).toMatchObject({ total: 27 });
      expect(await list({ scope: "closed" })).toMatchObject({ total: 26 });
      expect(
        await list({ scope: "reusable", search: "  DESIGN   ", tag: "Cafe\u0301" }),
      ).toMatchObject({ total: 18 });
      expect((await list({ scope: "oneOff", search: "strategy" })).events.map((e) => e.id)).toEqual(
        [invite.id],
      );
      expect(await list({ scope: "reusable", search: "strategy", page: 8 })).toMatchObject({
        total: 0,
        page: 1,
        events: [],
      });
      await post("bookings", booking(invite.id));
      expect(
        (await list({ scope: "closed", tag: "café", search: "Strategy" })).events[0].bookingStatus,
      ).toBe("accepted");
    });
    it("keeps a held invitation open without leaking a private tag or allowing a guest edit", async () => {
      const e = await makeInvite({ tags: ["Company", "company", " My time "] });
      expect(e.tags).toEqual(["Company", "My time"]);
      const hold = await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
      const changed = await patch(e.id, ["Staff", "Review / Q2"], e.version);
      expect(changed.version).toBe(e.version + 1);
      expect(await ok("slots/reservations/" + hold.uid)).toMatchObject({ slotStart: first });
      expect(await ok("!invites?tag=staff")).toHaveLength(1);
      const b = await post("bookings", { ...booking(e.id), reservationUid: hold.uid });
      const path = "bookings/" + b.uid;
      const owner = await ok("!" + path);
      expect(owner.tags).toEqual(changed.tags);
      const tagPath = path + "/tags";
      expect((await call(tagPath, "POST", { tags: ["X"] }, proof(b))).status).toBe(401);
      expect((await call("guest/tags", "POST", { tags: ["X"] }, proof(b))).status).toBe(403);
      const guest = await ok("guest", "GET", undefined, proof(b));
      const moved = await post("guest/reschedule", { start: next }, proof(b));
      const listing = JSON.stringify([b, guest, moved]);
      expect(listing).not.toContain("Staff");
      for (const row of [b, guest, moved]) expect(row).not.toHaveProperty("tags");
      expect((await ok("!" + path)).tags).toEqual(changed.tags);
      expect(
        (await call("!" + tagPath, "POST", { tags: [] }, { "if-match": String(owner.version) }))
          .status,
      ).toBe(412);
      const labeled = await post("!" + tagPath, { tags: ["Follow up", "follow up"] });
      expect(labeled.tags).toEqual(["Follow up"]);
      expect((await ok("!bookings?tag=follow+UP"))[0].uid).toBe(b.uid);
      expect((await ok("!bookings?tag=follow")).length).toBe(0);
      expect((await call("!bookings?tag=staff&tag=follow")).status).toBe(422);
      expect((await call("!bookings?tag=%20%20")).status).toBe(422);
      expect((await post("!" + tagPath, { tags: ["Follow up"] })).version).toBe(labeled.version);
      for (const bad of [
        null,
        [""],
        ["\n"],
        ["a\nb"],
        ["a".repeat(41)],
        Array(17).fill("abc"),
        ["a", 8],
      ])
        expect((await call("!" + tagPath, "POST", { tags: bad })).status).toBe(422);
      await post("!" + path + "/cancel", {});
      expect((await post("!" + tagPath, { tags: [] })).tags).toEqual([]);
    });
    it("takes a private snapshot at booking and filters upcoming and historical rows", async () => {
      const e = await post("!event-types", { ...event, tags: ["Client A"] });
      const b = await post("bookings", booking(e.id));
      await patch(e.id, ["Client B"], e.version);
      expect((await ok("!event-types?tag=CLIENT+B"))[0].id).toBe(e.id);
      expect(JSON.stringify(await ok("public/anveio/design-review"))).not.toContain("Client B");
      await post("bookings", booking(e.id, next));
      const rows = await ok("!bookings");
      expect(rows.find((r) => r.uid === b.uid).tags).toEqual(["Client A"]);
      const pick = (searchTerm, filters = []) =>
        filteredBookings(rows, { filters, searchTerm, sorting: [] }, "UTC", 0).map((r) => r.uid);
      expect(pick("Client A")).toEqual([b.uid]);
      expect(pick("", [{ type: "multiSelect", id: "tags", value: ["client a", "other"] }])).toEqual(
        [b.uid],
      );
      expect(await ok("!bookings?tag=client+b")).toHaveLength(1);
      expect(
        (
          await call(
            "!event-types/" + e.id,
            "PATCH",
            { tags: ["stale"] },
            { "if-match": String(e.version) },
          )
        ).status,
      ).toBe(412);
    });
    it("keeps open proposals decidable after only a tag edit and cannot restore an invalidated proposal", async () => {
      const e = await post("!event-types", { ...event, bookingProposalCount: 2 });
      const guest = await post("proposals", {
        eventTypeId: e.id,
        starts: [first, next],
        attendee: person,
      });
      const verify = { "x-anveio-proposal": guest.receiptId };
      const link = await patch(e.id, ["Review only"], e.version);
      const view = () => ok("proposal", "GET", undefined, verify);
      expect(await view()).toMatchObject({ status: "pending" });
      expect(JSON.stringify(await view())).not.toContain("Review only");
      const changed = await ok(
        "!event-types/" + e.id,
        "PATCH",
        { location: "Office" },
        { "if-match": String(link.version) },
      );
      await patch(e.id, ["Revised"], changed.version);
      expect((await view()).status).toBe("expired");
    });
  });
}
