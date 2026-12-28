import { describe, it, expect } from "vitest";
export default function actionsCases({
  call,
  ok,
  post,
  makeInvite,
  event,
  person,
  booking,
  first,
  next,
  setNow,
  advance,
}) {
  describe("booking actions", () => {
    const receipt = (b) => ({ "x-anveio-booking": b.receiptId });
    const path = (b) => "!bookings/" + b.uid;
    const fetch = (b) => ok("guest", "GET", undefined, receipt(b));
    const ask = (b, reason = "My flight changed") =>
      post(path(b) + "/request-reschedule", { rescheduleReason: reason });
    it("releases the original time, offers only the remaining one-off options and keeps the link spent", async () => {
      const i = await makeInvite();
      const b = await post("bookings", booking(i.id));
      expect(
        (await call("bookings/" + b.uid + "/request-reschedule", "POST", {}, receipt(b))).status,
      ).toBe(401);
      const asked = await ask(b);
      expect(asked).toMatchObject({
        status: "cancelled",
        changeRequest: { reason: "My flight changed", priorStatus: "accepted" },
      });
      expect((await fetch(b)).status).toBe("cancelled");
      expect((await call(path(b) + "/request-reschedule", "POST", {})).status).toBe(409);
      const e = await post("!event-types", event);
      expect((await post("bookings", booking(e.id))).status).toBe("accepted");
      expect((await call("bookings", "POST", booking(i.id, next))).status).toBe(410);
      expect(
        (
          await call(
            "guest/reschedule",
            "POST",
            { start: next },
            { ...receipt(b), "if-match": String(b.version) },
          )
        ).status,
      ).toBe(412);
      setNow("2027-01-04T23:00:00Z");
      const choices = await ok("guest/options", "GET", undefined, receipt(b));
      expect(choices.options.map((x) => x.start)).toEqual([next]);
      expect(
        (await call("guest/reschedule", "POST", { start: "2027-01-06T16:00:00Z" }, receipt(b))).ok,
      ).toBe(false);
      const moved = await post("guest/reschedule", { start: next }, receipt(b));
      expect(moved).toMatchObject({ uid: b.uid, start: next, status: "accepted" });
      expect(moved.changeRequest).toBeUndefined();
      expect((await call("i/" + i.id)).status).toBe(410);
    });
    it("enforces caps and approval on replacement and does not resurrect closed receipts", async () => {
      const e = await post("!event-types", {
        ...event,
        confirmationPolicy: { type: "always" },
        bookerActiveBookingsLimit: 1,
      });
      const b = await post("bookings", booking(e.id));
      await post(path(b) + "/confirm", {});
      await ask(b);
      const rival = await post("bookings", booking(e.id, "2027-01-06T16:00:00Z"));
      expect((await call("guest/reschedule", "POST", { start: next }, receipt(b))).status).toBe(
        409,
      );
      await post(path(rival) + "/decline", {});
      expect((await post("guest/reschedule", { start: next }, receipt(b))).status).toBe("pending");
      await ask(b);
      await post("guest/cancel", {}, receipt(b));
      expect((await fetch(b)).changeRequest).toBeUndefined();
      expect((await call("guest/options", "GET", undefined, receipt(b))).status).toBe(410);
      expect((await call("guest/reschedule", "POST", { start: first }, receipt(b))).status).toBe(
        409,
      );
      expect(
        (await call("slots?start=2027-01-04&end=2027-01-05", "GET", undefined, receipt(b))).status,
      ).toBe(410);
    });
    it("rejects a request with no alternative and closes the offer after 30 days", async () => {
      const single = await makeInvite({ options: [first] });
      const only = await post("bookings", booking(single.id));
      expect((await call(path(only) + "/request-reschedule", "POST", {})).status).toBe(409);
      expect((await fetch(only)).status).toBe("accepted");
      const e = await post("!event-types", event);
      const b = await post("bookings", booking(e.id, next));
      await ask(b);
      setNow("2027-01-31T00:00:00Z");
      expect((await call("guest/options", "GET", undefined, receipt(b))).status).toBe(410);
      expect(
        (await call("guest/reschedule", "POST", { start: "2027-02-01T16:00:00Z" }, receipt(b)))
          .status,
      ).toBe(409);
    });
    it("keeps new guest addresses unique across typed entries, contacts and tags without exporting private notes", async () => {
      const e = await post("!event-types", { ...event, allowGuests: true });
      const b = await post("bookings", booking(e.id));
      const tag = await post("!contacts/tags", { name: "Studio" });
      const c = await post("!contacts", {
        name: "Amaya",
        email: "first@example.test",
        note: "DONOTSHOW",
        tagIds: [tag.id],
      });
      await post("!contacts", { name: "Rita", email: "second@example.test", tagIds: [tag.id] });
      const extra = {
        email: "FIRST@example.test",
        name: "Amy",
        timeZone: "Asia/Tokyo",
        phoneNumber: "+12223334444",
        language: "ja",
      };
      const url = path(b) + "/guests";
      const result = await post(url, {
        guests: [extra, person.email, "third@example.test"],
        contactIds: [c.id],
        contactTagIds: [tag.id],
      });
      expect(result.guests).toEqual([
        "first@example.test",
        "third@example.test",
        "second@example.test",
      ]);
      expect(await ok(path(b) + "/attendees/1")).toMatchObject({
        ...extra,
        email: "first@example.test",
      });
      expect(await ok(path(b) + "/attendees/3")).toMatchObject({ name: "Rita" });
      expect(JSON.stringify(await fetch(b))).not.toMatch(
        /DONOTSHOW|12223334444|guestProfiles|Amaya|Rita/,
      );
      expect(
        (
          await call(url, "POST", {
            guests: ["four@example.test"],
            contactIds: [crypto.randomUUID()],
          })
        ).status,
      ).toBe(400);
      expect((await call(url, "POST", { contactTagIds: [crypto.randomUUID()] })).status).toBe(400);
      expect((await fetch(b)).guests).toHaveLength(3);
      expect(await ok(path(b) + "/references")).toEqual([
        {
          id: b.uid,
          eventUid: b.uid + "@anveio.com",
          type: "anveio_calendar",
          destinationCalendarId: "anveio",
        },
      ]);
      expect(
        (await call("bookings/" + b.uid + "/references", "GET", undefined, receipt(b))).status,
      ).toBe(401);
    });

    it("checks nested booking references against the team and keeps the private receipt out of exports", async () => {
      const scheduleId = (await ok("!schedules/default")).id;
      const host = await post("!hosts", { name: "Taylor", scheduleId });
      const org = "!organizations/local/teams";
      const t = await post(org, { name: "Studio", hostIds: [host.id] });
      const u = await post(org, { name: "Workshop", hostIds: [host.id] });
      const e = await post("!teams/" + t.id + "/event-types", {
        ...event,
        slug: "work",
        schedulingType: "roundRobin",
        assignAllTeamMembers: true,
      });
      const b = await post("bookings", booking(e.id));
      const ref = (team) => org + "/" + team.id + "/bookings/" + b.uid + "/references";
      expect((await ok("!bookings?teamId=" + t.id)).map((row) => row.uid)).toEqual([b.uid]);
      expect(await ok("!bookings?teamsIds=" + u.id)).toEqual([]);
      expect(await ok("!bookings?teamsIds=" + [u.id, t.id].join(","))).toHaveLength(1);
      expect(await ok(ref(t))).toEqual(await ok(path(b) + "/references"));
      expect(JSON.stringify(await ok(ref(t)))).not.toContain(b.receiptId);
      expect((await call(ref(u))).status).toBe(404);
    });
    it("rejects oversize batches and retries atomically, enforces total and minute limits", async () => {
      const e = await post("!event-types", { ...event, allowGuests: true });
      const b = await post("bookings", booking(e.id));
      const url = path(b) + "/guests";
      const guests = (n, k = 1) => ({
        guests: Array.from({ length: k }, (_, i) => n + i + "@example.test"),
      });
      expect((await call(url, "POST", guests(0, 11))).status).toBe(400);
      for (let i = 0; i < 5; i++) await post(url, guests(i));
      expect((await call(url, "POST", guests(5))).status).toBe(429);
      advance(1);
      await post(url, guests(5, 10));
      await post(url, guests(15, 10));
      expect((await call(url, "POST", guests(25, 6))).status).toBe(400);
      expect((await post(url, guests(25, 5))).guests).toHaveLength(30);
      const tag = await post("!contacts/tags", { name: "Too many" });
      await post("!contacts", { email: "more@example.test", tagIds: [tag.id] });
      expect((await call(url, "POST", { contactTagIds: [tag.id] })).status).toBe(400);
      expect((await fetch(b)).guests).toHaveLength(30);
    });
  });
}
