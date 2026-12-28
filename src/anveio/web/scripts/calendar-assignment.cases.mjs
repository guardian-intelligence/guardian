import { describe, expect, it } from "vitest";
export default function assignmentCases({
  ok,
  call,
  post,
  booking,
  event,
  first,
  next,
  makeInvite,
}) {
  async function setup(config = {}) {
    const { id: scheduleId } = await ok("!schedules/default");
    const a = await post("!hosts", { name: "Morgan", scheduleId });
    const b = await post("!hosts", { name: "Quinn", scheduleId });
    const e = await post("!event-types", {
      ...event,
      mode: "roundRobin",
      hostIds: [a.id, b.id],
      ...config,
    });
    return { a, b, e };
  }
  const at = "2027-01-04T07:30:00.000Z";
  const query = "?start=2027-01-04&end=2027-01-04";
  describe("Host administration and explanations", () => {
    it("diagnoses a link using the same per-host interval as the booking and protects conflict details", async () => {
      const { a, b, e } = await setup();
      const schedule = await post("!schedules", {
        name: "Offset",
        timeZone: "UTC",
        availability: [{ days: ["Monday"], startTime: "09:15", endTime: "17:15" }],
      });
      await ok("!hosts/" + a.id, "PATCH", { scheduleId: schedule.id, priority: 10 });
      const explain = "event-types/" + e.id + "/troubleshoot?start=" + first;
      expect((await call(explain)).status).toBe(401);
      const result = await ok("!" + explain);
      expect(result.hosts.find((h) => h.id === a.id).restrictions).toEqual(["INTERVAL"]);
      expect(result.selected).toEqual([b.id]);
      expect((await post("bookings", booking(e.id))).hostNames).toEqual(["Quinn"]);
      const after = await ok("!" + explain);
      expect(after.available).toBe(false);
      expect(after.hosts.find((h) => h.id === b.id).restrictions).toContain("CONFLICT");
      await post("!busy", { start: first, end: next, title: "Hidden subject" });
      expect(JSON.stringify(await ok("!" + explain))).not.toContain("Hidden subject");
    });
    it("selects a specific host, reassigns automatically or deliberately and retains the booking UID", async () => {
      const { a, b, e } = await setup();
      const select = "bookings/with-host/" + a.id;
      expect((await call(select, "POST", booking(e.id))).status).toBe(401);
      const booked = await post("!" + select, booking(e.id));
      expect(booked.hostIds).toEqual([a.id]);
      const base = "!bookings/" + booked.uid;
      expect((await ok(base + "/reassignment-options")).options).toEqual([
        expect.objectContaining({ uuid: b.id, status: "available" }),
      ]);
      const auto = await post(base + "/reassign", { reason: "Change of shift" });
      expect(auto.bookingUid).toBe(booked.uid);
      expect(auto.reassignedTo.uuid).toBe(b.id);
      await post(base + "/reassign/" + a.id, { reason: "Host back" });
      const moved = await post("!bookings/with-host/" + b.id + "/" + booked.uid + "/reschedule", {
        start: next,
      });
      expect(moved.uid).toBe(booked.uid);
      expect(moved.hostIds).toEqual([b.id]);
      const other = await post("!" + select, {
        ...booking(e.id, next),
        attendee: { ...booking(e.id).attendee, email: "other@example.test" },
      });
      expect((await ok(base + "/reassignment-options")).options[0].status).toBe("unavailable");
      expect((await call(base + "/reassign", "POST", { userUuid: a.id })).status).toBe(409);
      expect((await ok(base)).hostIds).toEqual([b.id]);
      expect((await ok("!bookings/" + other.uid)).hostIds).toEqual([a.id]);
      expect(
        (await ok("guest", "GET", undefined, { "x-anveio-booking": booked.receiptId })).hostNames,
      ).toEqual(["Quinn"]);
    });
    it("reports and logs an explicit override privately and preserves hard conflicts and one-off choices", async () => {
      const e = await post("!event-types", event);
      const list = "slots/host-overrides/owner" + query + "&eventTypeId=" + e.id;
      expect((await call(list)).status).toBe(401);
      const rows = (await ok("!" + list)).slots["2027-01-04"];
      expect(rows.find((r) => r.time === at)).toMatchObject({
        bypassed: true,
        overrideReasons: ["HOURS"],
      });
      const body = booking(e.id, at),
        url = "bookings/force/owner";
      expect((await call(url, "POST", body)).status).toBe(401);
      expect((await call("bookings", "POST", body)).status).toBe(409);
      expect((await call("bookings", "POST", { ...body, allowConflicts: true })).status).toBe(422);
      const header = { "idempotency-key": crypto.randomUUID() };
      const saved = await post("!" + url, body, header);
      expect((await post("!" + url, body, header)).uid).toBe(saved.uid);
      expect((await call("bookings", "POST", body, header)).status).toBe(409);
      expect(
        (
          await call("!" + url, "POST", {
            ...body,
            allowConflicts: true,
            attendee: { ...body.attendee, email: "second@example.test" },
          })
        ).status,
      ).toBe(409);
      const history = "bookings/" + saved.uid + "/availability-overrides";
      expect((await call(history)).status).toBe(401);
      expect((await ok("!" + history)).items).toEqual([
        expect.objectContaining({ restrictions: ["HOURS"], start: at }),
      ]);
      await post("!busy", {
        start: next,
        end: "2027-01-05T17:00:00Z",
        title: "Private appointment",
      });
      const move = "!" + url + "/" + saved.uid + "/reschedule";
      expect((await call(move, "POST", { start: next })).status).toBe(409);
      await post(move, { start: next, allowConflicts: true });
      const audit = await ok("!" + history);
      expect(audit.items).toHaveLength(2);
      expect(audit.items.some((i) => i.restrictions.includes("BUSY"))).toBe(true);
      expect(JSON.stringify(audit)).not.toContain("Private appointment");
      const inv = await makeInvite({ options: [first] });
      expect((await call("!" + url, "POST", booking(inv.id, at))).status).toBe(409);
    });
    it("keeps mandatory hosts, routing filters and guest holds enforced even for the organizer", async () => {
      const { a, b, e } = await setup();
      const group = await post("!event-types", {
        ...event,
        mode: "collective",
        hostIds: [a.id, b.id],
        slug: "discussion",
      });
      expect((await call("!bookings/force/" + a.id, "POST", booking(group.id, at))).status).toBe(
        409,
      );
      const f = await post("!routing-forms", {
        slug: "filter",
        name: "Filter",
        enabled: true,
        fields: [{ slug: "dept", label: "Department", type: "text" }],
        fallback: { type: "eventTypeRedirectUrl", eventTypeId: e.id, hostIds: [b.id] },
      });
      const calculate = "!routing-forms/" + f.id + "/calculate-host-override-slots/";
      expect((await call(calculate + a.id + query, "POST", { dept: "ops" })).status).toBe(422);
      const result = await post(calculate + b.id + query, { dept: "ops" });
      expect(result.slots["2027-01-04"].find((r) => r.time === at).bypassed).toBe(true);
      const {
        routing: { responseId },
      } = await post("r/filter", { answers: { dept: "ops" }, version: 1 });
      const hold = await post("slots/reservations", {
        eventTypeId: e.id,
        slotStart: first,
        routingFormResponseId: responseId,
      });
      expect(
        (await call("!bookings/force/" + b.id, "POST", { ...booking(e.id), allowConflicts: true }))
          .status,
      ).toBe(409);
      await ok("slots/reservations/" + hold.uid, "DELETE");
      expect(
        (
          await call("!bookings/force/" + a.id, "POST", {
            ...booking(e.id),
            routingFormResponseId: responseId,
          })
        ).status,
      ).toBe(422);
    });
  });
}
