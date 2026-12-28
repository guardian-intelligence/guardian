import { describe, expect, it } from "vitest";

export default function replacementCases({
  post,
  call,
  ok,
  first,
  next,
  booking,
  makeInvite,
  setNow,
  event,
}) {
  const third = "2027-01-06T16:00:00.000Z";
  const fourth = "2027-01-07T16:00:00.000Z";
  const path = (b) => "!bookings/" + b.uid + "/request-reschedule";
  const proof = (b) => ({ "x-anveio-booking": b.receiptId });
  const read = (b) => ok("guest", "GET", undefined, proof(b));
  const options = async (b) =>
    (await ok("guest/options", "GET", undefined, proof(b))).options.map((x) => x.start);
  const arrange = async (input = {}) => {
    const i = await makeInvite({ options: [first], ...input });
    return post("bookings", booking(i.id));
  };
  const agenda = "!calendars/agenda?dateFrom=2027-01-04&dateTo=2027-01-08";
  const busy = "!calendars/busy-times?dateFrom=2027-01-04&dateTo=2027-01-08";
  describe("one-off replacement offers", () => {
    it("keeps only the private replacement options with their buffers and preserves the original link history", async () => {
      const b = await arrange({ beforeEventBuffer: 10, afterEventBuffer: 15 });
      const e = await post("!event-types", event);
      const asked = await post(path(b), {
        options: [fourth, next, third],
        rescheduleReason: "Change of plan",
      });
      expect(asked.replacementOptions).toEqual([next, third, fourth]);
      expect(asked.changeRequest).toMatchObject({ reason: "Change of plan", expiresAt: fourth });
      expect(await options(b)).toEqual([next, third, fourth]);
      expect(await read(b)).not.toHaveProperty("replacementOptions");
      const slots = await ok("slots?format=range", "GET", undefined, proof(b));
      expect(
        Object.values(slots)
          .flat()
          .map((x) => x.start),
      ).toEqual([next, third, fourth]);
      expect((await ok("!workspace")).events.find((x) => x.id === b.eventTypeId).options).toEqual([
        first,
      ]);
      expect((await call("i/" + b.eventTypeId)).status).toBe(410);
      const occupied = await ok(busy);
      expect(occupied).toHaveLength(3);
      expect(occupied[0]).toMatchObject({
        start: "2027-01-05T15:50:00.000Z",
        end: "2027-01-05T16:45:00.000Z",
      });
      expect(
        (await ok(agenda)).blocks.filter((x) => x.bookingUid === b.uid && x.kind === "option"),
      ).toHaveLength(3);
      for (const start of [
        next,
        third,
        fourth,
        "2027-01-05T15:30:00.000Z",
        "2027-01-07T16:30:00.000Z",
      ]) {
        expect((await call("bookings", "POST", booking(e.id, start))).status).toBe(409);
      }
      expect((await post("bookings", booking(e.id))).status).toBe("accepted");
      expect(
        (await call("guest/reschedule", "POST", { start: "2027-01-06T15:00:00Z" }, proof(b))).ok,
      ).toBe(false);
      expect(
        (
          await call(
            "guest/reschedule",
            "POST",
            { start: third },
            { ...proof(b), "if-match": String(b.version) },
          )
        ).status,
      ).toBe(412);
      const changed = await post(
        "guest/reschedule",
        { start: third },
        { ...proof(b), "if-match": String(asked.version) },
      );
      expect(changed).toMatchObject({ uid: b.uid, status: "accepted", start: third });
      expect(changed).not.toHaveProperty("changeRequest");
      expect((await ok(agenda)).blocks.filter((x) => x.kind === "option")).toHaveLength(0);
      expect((await post("bookings", booking(e.id, next))).start).toBe(next);
      const moved = await post("guest/reschedule", { start: fourth }, proof(b));
      expect(moved.uid).toBe(b.uid);
      expect((await call("i/" + b.eventTypeId)).status).toBe(410);
    });
    it("previews a private replacement without reserve or buffer overrides and agrees with host move checks", async () => {
      const b = await arrange({ afterEventBuffer: 30 });
      const preview =
        "!invites/availability?bookingUid=" +
        b.uid +
        "&eventTypeId=" +
        b.eventTypeId +
        "&lengthInMinutes=30&afterEventBuffer=0";
      const other = await makeInvite({ options: ["2027-01-05T16:45:00Z"] });
      const overlap = "2027-01-04T16:10:00.000Z";
      const q = preview + "&start=" + [first, overlap, next, third].join("&start=");
      const before = await ok("!workspace/revision");
      expect((await call(q.slice(1))).status).toBe(401);
      expect((await call(q.replace(b.eventTypeId, other.id))).status).toBe(404);
      expect((await ok(q)).map((x) => x.available)).toEqual([false, true, false, true]);
      expect(await ok("!workspace/revision")).toBe(before);
      const asked = await post(path(b), { options: [overlap, third] });
      expect(asked.replacementOptions).toEqual([overlap, third]);
      const verify =
        "!event-types/" + b.eventTypeId + "/troubleshoot?bookingUid=" + b.uid + "&start=";
      expect((await ok(verify + third)).available).toBe(true);
      expect((await ok(verify + first)).available).toBe(false);
      expect((await call(q)).status).toBe(409);
      expect((await post("guest/reschedule", { start: overlap }, proof(b))).start).toBe(overlap);
      expect((await post("!bookings/" + b.uid + "/reschedule", { start: third })).start).toBe(
        third,
      );
    });
    it("keeps the active time on bad, stale, unauthorized, conflicting and empty offers", async () => {
      const b = await arrange({ options: [first, next] });
      const e = await post("!event-types", event);
      const blocked = await post("bookings", booking(e.id, next));
      for (const value of [
        [],
        [third, third],
        [first],
        ["2027-01-07T16:00:01Z"],
        [next, third, fourth, "2027-01-08T16:00:00Z"],
        [third, "2027-01-06T17:00:00+01:00"],
        null,
      ]) {
        expect((await call(path(b), "POST", { options: value })).status).toBe(422);
      }
      for (const raw of [{}, { options: [next, third] }, { options: ["2026-12-30T16:00:00Z"] }]) {
        expect((await call(path(b), "POST", raw)).status).toBe(409);
      }
      expect((await call(path(b), "POST", { options: [third] }, { "if-match": "77" })).status).toBe(
        412,
      );
      expect(
        (await call("guest/request-reschedule", "POST", { options: [third] }, proof(b))).status,
      ).toBe(403);
      expect((await call(path(blocked), "POST", { options: [third] })).status).toBe(422);
      for (const row of [b, blocked]) {
        expect(await read(row)).toMatchObject({
          status: "accepted",
          version: row.version,
          start: row.start,
        });
      }
      expect(await ok(busy)).toHaveLength(2);
    });
    it("honors notice, expiry and the original hold preference", async () => {
      const b = await arrange({ minimumBookingNotice: 30, expiresAt: "2027-01-02T00:00:00Z" });
      setNow("2027-01-03T01:00:00Z");
      const ask = await post(path(b), { options: [next, third] });
      expect(ask.changeRequest.expiresAt).toBe("2027-01-06T15:30:00.000Z");
      setNow("2027-01-05T15:30:00Z");
      expect(await options(b)).toEqual([third]);
      expect(await ok(busy)).toHaveLength(1);
      setNow("2027-01-06T15:30:00Z");
      expect(await ok(busy)).toHaveLength(0);
      expect((await call("guest/options", "GET", undefined, proof(b))).status).toBe(410);
      expect((await call("guest/reschedule", "POST", { start: third }, proof(b))).status).toBe(409);
    });
    it("leaves options unheld when requested, rechecks on acceptance and respects host approval", async () => {
      const b = await arrange({ holdOptions: false, confirmationPolicy: { type: "always" } });
      await post(path(b), { options: [next, third] });
      expect(await ok(busy)).toHaveLength(0);
      const e = await post("!event-types", event);
      await post("bookings", booking(e.id, next));
      expect(await options(b)).toEqual([third]);
      expect((await call("guest/reschedule", "POST", { start: next }, proof(b))).status).toBe(409);
      expect((await post("guest/reschedule", { start: third }, proof(b))).status).toBe("pending");
    });
    for (const owner of [true, false])
      it(
        "releases the new choices after " + (owner ? "organizer withdrawal" : "guest refusal"),
        async () => {
          const b = await arrange();
          await post(path(b), { options: [next] });
          expect(await ok(busy)).toHaveLength(1);
          await post(
            owner ? "!bookings/" + b.uid + "/cancel" : "guest/cancel",
            {},
            owner ? {} : proof(b),
          );
          expect(await ok(busy)).toHaveLength(0);
          expect((await read(b)).disableRescheduling).toBe(true);
          expect((await call("i/" + b.eventTypeId)).status).toBe(410);
          expect((await call("guest/reschedule", "POST", { start: next }, proof(b))).status).toBe(
            409,
          );
        },
      );
  });
}
