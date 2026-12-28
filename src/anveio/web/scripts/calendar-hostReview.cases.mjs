import { describe, it, expect } from "vitest";
export default function hostReviewCases({
  ok,
  call,
  post,
  event,
  booking,
  makeInvite,
  first,
  next,
}) {
  const day = "2027-01-04";
  const at = (time) => day + "T" + time + ":00.000Z";
  const force = "!bookings/force/owner",
    regular = "!bookings/with-host/owner";
  const allFlags = { allowConflicts: true, allowBookingOutOfBounds: true, skipBookingLimits: true };
  const list = async (e) =>
    (
      await ok(
        "!slots/host-overrides/owner?start=" +
          day +
          "&end=" +
          day +
          "&eventTypeId=" +
          e.id +
          "&allowConflicts=true&allowBookingOutOfBounds=true&skipBookingLimits=true",
      )
    ).slots[day];
  describe("Book for a guest", () => {
    it("serves just the eligible link for this host and checks its version after idempotent replay", async () => {
      const e = await post("!event-types", { ...event, hidden: true });
      const path = "event-types/" + e.id + "/host-booking";
      expect((await call(path)).status).toBe(401);
      const info = await ok("!" + path);
      expect(info).toMatchObject({ id: e.id, version: e.version, timeZone: "UTC", oneOff: false });
      expect(info).not.toHaveProperty("bookings");
      const invite = await makeInvite({ options: [next] });
      expect((await call("!event-types/" + invite.id + "/host-booking")).status).toBe(422);
      const headers = { "if-match": String(info.version), "idempotency-key": crypto.randomUUID() };
      const b = booking(e.id);
      expect((await call(regular, "POST", { ...b, expectedOverrides: [] })).status).toBe(422);
      const res = await call(regular, "POST", b, headers);
      expect(res.status).toBe(201);
      const uid = (await res.json()).data.uid;
      await ok("!event-types/" + e.id, "PATCH", { title: "Changed" });
      expect((await post(regular, b, headers)).uid).toBe(uid);
      expect(
        (
          await call(regular, "POST", booking(e.id, at("12:00")), {
            "if-match": String(info.version),
          })
        ).status,
      ).toBe(412);
      expect((await ok("!bookings/" + uid + "/availability-overrides")).items).toHaveLength(0);
    });
    it("requires a new review if the current restrictions change, even on a retry or move", async () => {
      const e = await post("!event-types", event);
      const start = at("06:20");
      const guide =
        "!event-types/" +
        e.id +
        "/troubleshoot?start=" +
        start +
        "&overrideHost=owner&allowConflicts=true";
      const check = await ok(guide);
      expect(check.hosts[0]).toMatchObject({ available: true, bypassed: ["HOURS"] });
      const body = {
        ...booking(e.id, start),
        ...allFlags,
        expectedOverrides: check.hosts[0].bypassed,
      };
      const header = { "idempotency-key": crypto.randomUUID() };
      await post("!busy", { start, end: at("07:00"), title: "Private conflict" });
      expect((await call(force, "POST", body, header)).status).toBe(409);
      expect(
        (await call(force, "POST", { ...body, expectedOverrides: ["BUSY", "BUSY"] })).status,
      ).toBe(409);
      expect((await call(force, "POST", { ...body, expectedOverrides: ["BAD"] })).status).toBe(422);
      expect((await call("bookings", "POST", body)).status).toBe(422);
      const updated = { ...body, expectedOverrides: ["BUSY", "HOURS"] };
      const res = await call(force, "POST", updated, header);
      expect(res.status).toBe(201);
      const b = (await res.json()).data;
      expect((await post(force, updated, header)).uid).toBe(b.uid);
      expect((await call(force, "POST", body, header)).status).toBe(409);
      const move = force + "/" + b.uid + "/reschedule";
      expect((await call(move, "POST", { start: first, expectedOverrides: ["BUSY"] })).status).toBe(
        409,
      );
      expect((await call(move, "POST", { start: first, expectedOverrides: [] })).status).toBe(201);
      const logs = await ok("!bookings/" + b.uid + "/availability-overrides");
      expect(logs.items).toHaveLength(2);
      expect(logs.items.find((r) => r.start === start).restrictions).toEqual(["HOURS", "BUSY"]);
      expect(JSON.stringify(logs)).not.toContain("Private conflict");
    });
    it("deduplicates host moves and rejects missing or changed versioned request keys", async () => {
      const e = await post("!event-types", event);
      const version = { "cal-api-version": "2026-02-25" };
      const write = { ...version, "Idempotency-Key": crypto.randomUUID() };
      expect((await call(force, "POST", booking(e.id), version)).status).toBe(422);
      const meeting = await post(force, booking(e.id), write);
      const to = force + "/" + meeting.uid + "/reschedule";
      const body = { start: next, expectedOverrides: [] };
      expect((await call(to, "POST", body, version)).status).toBe(422);
      expect((await call(to, "POST", body, write)).status).toBe(409);
      const retry = {
        ...version,
        "Idempotency-Key": crypto.randomUUID(),
        "If-Match": String(meeting.version),
      };
      const changed = await post(to, body, retry);
      expect(changed.start).toBe(next);
      expect(await post(to, body, retry)).toEqual(changed);
      expect((await call(to, "POST", { ...body, start: first }, retry)).status).toBe(409);
      expect((await ok("!bookings/" + meeting.uid + "/availability-overrides")).items).toHaveLength(
        2,
      );
      const start = at("11:00");
      const undo = regular + "/" + meeting.uid + "/reschedule";
      const another = { "Idempotency-Key": crypto.randomUUID() };
      expect((await post(undo, { start }, another)).start).toBe(start);
      expect((await post(to, body, retry)).start).toBe(start);
      expect((await post(undo, { start }, another)).version).toBe(changed.version + 1);
    });
    it("returns time on selected-host slots and filters host options without disclosing a different directory", async () => {
      const e = await post("!event-types", event);
      const route = "!slots/host-override-options/" + e.id;
      expect((await ok(route + "?search=ANVEIO")).hosts.map((h) => h.id)).toEqual(["owner"]);
      expect((await ok(route + "?search=other")).hosts).toEqual([]);
      expect((await ok(route + "?afterUserId=owner")).hosts).toEqual([]);
      expect((await call(route + "?afterUserId=ghost")).status).toBe(422);
      const times = (
        await ok("!slots/with-host/owner?eventTypeId=" + e.id + "&start=" + day + "&end=" + day)
      ).slots[day];
      expect(times).toContainEqual({ start: first, time: first });
    });
    it("keeps the first start green and requires a review for a start hidden by first-only", async () => {
      const e = await post("!event-types", { ...event, onlyShowFirstAvailableSlot: true });
      const rows = await list(e);
      expect(rows.find((s) => s.time === at("09:00")).bypassed).toBe(false);
      expect(rows.find((s) => s.time === first).overrideReasons).toEqual(["FIRST_ONLY"]);
      expect((await call(force, "POST", { ...booking(e.id), expectedOverrides: [] })).status).toBe(
        409,
      );
      expect(
        (await post(force, { ...booking(e.id), expectedOverrides: ["FIRST_ONLY"] })).start,
      ).toBe(first);
    });
    it("includes the optimized off-grid start as open for the organizer and guest", async () => {
      const h = await post("!schedules", {
        name: "Studio",
        timeZone: "UTC",
        availability: [{ days: ["Monday"], startTime: "09:00", endTime: "11:30" }],
      });
      await post("!busy", { start: at("10:00"), end: at("10:15") });
      const e = await post("!event-types", {
        ...event,
        lengthInMinutes: 60,
        showOptimizedSlots: true,
        scheduleId: h.id,
      });
      const rows = await list(e);
      expect(rows.filter((s) => !s.bypassed).map((s) => s.start)).toEqual([
        at("09:00"),
        at("10:15"),
      ]);
      expect(
        (await post(force, { ...booking(e.id, at("10:15")), expectedOverrides: [] })).start,
      ).toBe(at("10:15"));
    });
    it("keeps absences and other guests’ holds protected even after explicit review", async () => {
      const e = await post("!event-types", event);
      await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
      await post("!me/ooo", { start: "2027-01-05", end: "2027-01-05" });
      for (const [start, code] of [
        [first, "HOLD"],
        [next, "AWAY"],
      ]) {
        const payload = { ...booking(e.id, start), ...allFlags, expectedOverrides: [code] };
        expect((await call(force, "POST", payload)).status).toBe(409);
      }
    });
  });
}
