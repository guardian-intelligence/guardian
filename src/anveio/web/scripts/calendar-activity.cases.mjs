import { describe, it, expect } from "vitest";
export default function activityCases({
  event,
  booking,
  makeInvite,
  first,
  next,
  person,
  advance,
  call,
  ok,
  post,
}) {
  const base = "!me/activity";
  const seen = (items) =>
    ok(base, "PATCH", { seen: items.map(({ id, version }) => ({ id, version })) });
  const counts = () => ok(base + "?view=count");
  const unread = () => ok(base + "?view=unread");
  describe("private guest activity", () => {
    it("limits counts to this owner and looks up contact names only on explicit review", async () => {
      expect(await counts()).toEqual({ unread: 0 });
      const e = await makeInvite({ location: "Secret room", hideLocation: true });
      const input = { ...booking(e.id), guests: ["friend@example.test"], notes: "Private notes" };
      const key = { "idempotency-key": crypto.randomUUID() };
      const b = await post("bookings", input, key);
      expect(await counts()).toEqual({ unread: 1 });
      const latest = await ok(base);
      expect(latest.items).toEqual([
        {
          id: b.uid,
          name: person.name,
          kind: "booking",
          action: "accepted",
          title: event.title,
          version: 1,
          status: "accepted",
          at: "2027-01-01T00:00:00.000Z",
          read: false,
          start: first,
          end: b.end,
        },
      ]);
      expect(JSON.stringify(latest)).not.toMatch(
        /Secret room|notes|@|receiptId|guests|answers|guest@example/i,
      );
      expect(JSON.stringify(latest)).not.toContain(b.receiptId);
      for (const path of ["me/activity", "me/activity?view=count", "me/activity?view=unread"]) {
        expect((await call(path)).status).toBe(401);
        expect(
          (await call(path, "GET", undefined, { "x-anveio-booking": b.receiptId })).status,
        ).toBe(401);
      }
      expect(
        (await call("me/activity", "PATCH", { seen: [{ id: b.uid, version: 1 }] })).status,
      ).toBe(401);
      expect(await seen(latest.items)).toEqual({ matched: 1, skipped: 0, unread: 0 });
      expect(await seen(latest.items)).toEqual({ matched: 1, skipped: 0, unread: 0 });
      await post("bookings", input, key);
      expect((await unread()).items).toHaveLength(0);
      expect((await ok(base)).items).toHaveLength(1);
      expect(
        await ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId }),
      ).not.toHaveProperty("activity");
    });
    it("keeps a newer move or cancellation unread even for simultaneous changes", async () => {
      const e = await makeInvite();
      const b = await post("bookings", booking(e.id));
      const h = { "x-anveio-booking": b.receiptId };
      const before = (await unread()).items;
      expect(
        (await call("guest/reschedule", "POST", { start: "2027-01-06T15:00:00Z" }, h)).ok,
      ).toBe(false);
      expect((await unread()).items).toEqual(before);
      await post("guest/reschedule", { start: next }, h);
      expect(await seen(before)).toEqual({ matched: 0, skipped: 1, unread: 1 });
      const move = await unread();
      expect(move.items).toHaveLength(1);
      expect(move.items[0]).toMatchObject({
        previousStart: first,
        start: next,
        action: "reschedule",
        read: false,
        version: 2,
      });
      await post("guest/cancel", { cancellationReason: "Confidential reason" }, h);
      expect(await seen(move.items)).toEqual({ matched: 0, skipped: 1, unread: 1 });
      const last = (await unread()).items;
      expect(last[0]).toMatchObject({ action: "cancel", status: "cancelled", version: 3 });
      expect(last[0]).not.toHaveProperty("previousStart");
      expect(JSON.stringify(last)).not.toContain("Confidential reason");
      expect((await seen(last)).unread).toBe(0);
      expect((await ok(base)).items[0].read).toBe(true);
    });
    it("shows current request decisions, never creates guest activity from an owner edit and ages items independently", async () => {
      const e = await makeInvite({ options: [first], confirmationPolicy: { type: "always" } });
      const b = await post("bookings", booking(e.id));
      expect((await ok(base)).items[0]).toMatchObject({ action: "pending", status: "pending" });
      const acknowledged = (await ok(base)).items;
      await post("!bookings/" + b.uid + "/confirm", {});
      expect((await ok(base)).items[0]).toMatchObject({ action: "pending", status: "accepted" });
      await seen(acknowledged);
      await post("!bookings/" + b.uid + "/cancel", {});
      const e2 = await makeInvite({ options: [next] });
      await post("!bookings", booking(e2.id, next));
      expect(await counts()).toEqual({ unread: 0 });
      advance(30 * 1440 - 1);
      expect((await ok(base)).total).toBe(1);
      advance(1);
      expect((await ok(base)).total).toBe(0);
      expect((await seen(acknowledged)).skipped).toBe(1);
      expect(await ok("!bookings/" + b.uid)).toHaveProperty("uid", b.uid);
    });
    it("supports pagination, validates batches, and records proposals without granting receipt access", async () => {
      const e = await post("!event-types", { ...event, bookingProposalCount: 2 });
      const p = await post("proposals", {
        eventTypeId: e.id,
        attendee: person,
        starts: [first, next],
      });
      const before = (await unread()).items;
      expect(before[0]).toMatchObject({ kind: "proposal", action: "proposed", status: "pending" });
      expect(JSON.stringify(before)).not.toContain(p.receiptId);
      const a = await makeInvite({ options: [first], holdOptions: false });
      advance(1);
      const b = await post("bookings", booking(a.id));
      expect((await ok(base + "?limit=1")).items[0].id).toBe(b.uid);
      expect(await ok(base + "?limit=1&page=2")).toMatchObject({
        page: 2,
        pages: 2,
        total: 2,
        unread: 2,
        items: before,
      });
      await seen(before);
      expect((await unread()).items).toHaveLength(1);
      await post("proposal/withdraw", {}, { "x-anveio-proposal": p.receiptId });
      expect(await seen(before)).toMatchObject({ unread: 2, skipped: 1 });
      expect((await unread()).items.find((r) => r.kind === "proposal")).toMatchObject({
        action: "withdrawn",
        status: "withdrawn",
        read: false,
      });
      const item = { id: b.uid, version: 1 };
      for (const marker of [
        [],
        [item, item],
        [{ ...item, version: 0 }],
        [{ ...item, reason: "no" }],
        Array(51).fill(item),
      ]) {
        expect((await call(base, "PATCH", { seen: marker })).status).toBe(422);
      }
      for (const query of ["view=everything", "limit=0", "limit=51", "page=-1", "page=1.2"])
        expect((await call(base + "?" + query)).status).toBe(422);
      expect((await call(base, "POST", {})).status).toBe(404);
      expect((await counts()).unread).toBe(2);
    });
  });
}
