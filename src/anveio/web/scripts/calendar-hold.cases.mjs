import { describe, expect, it } from "vitest";
const path = "slots/reservations";
const proof = () => ({ "idempotency-key": crypto.randomUUID() });
const lookup = (reference) => path + "?reference=" + reference;
export default function holdCases({
  call,
  ok,
  post,
  makeInvite,
  first,
  next,
  advance,
  booking,
  event,
}) {
  describe("hold and alias representations", () => {
    const v = { "cal-api-version": "2024-09-04" };
    const expiry = "2027-01-01T00:07:00.000Z";
    it("computes an exact flexible interval with a custom owner hold capped by the closing time", async () => {
      const e = await post("!event-types", {
        ...event,
        lengthInMinutesOptions: [45],
        slotInterval: 15,
      });
      const link = await post("!event-types/" + e.id + "/private-links", {
        maxUsageCount: 2,
        expiresAt: expiry,
      });
      const data = {
        privateLinkId: link.id,
        slotStart: first,
        slotDuration: 45,
        reservationDuration: 9,
      };
      expect((await call(path, "POST", data, v)).status).toBe(401);
      const active = await post("!" + path, data, v);
      expect(active).toMatchObject({
        eventTypeId: link.id,
        slotStart: first,
        slotEnd: "2027-01-04T16:45:00.000Z",
        slotDuration: 45,
        reservationDuration: 9,
        reservationUid: active.uid,
        reservationUntil: expiry,
      });
      const hold = path + "/" + active.uid;
      advance(1);
      expect((await call(hold, "PATCH", { ...data, slotStart: next }, v)).status).toBe(401);
      const after = await ok(hold);
      expect(after).toMatchObject({ ...active, serverTime: "2027-01-01T00:01:00.000Z" });
      const edited = await ok(
        "!" + hold,
        "PATCH",
        { ...data, slotStart: next, reservationDuration: 2 },
        v,
      );
      expect(edited).toMatchObject({
        holdVersion: 2,
        reservationUntil: "2027-01-01T00:03:00.000Z",
        reservationDuration: 2,
        slotStart: next,
        reservationUid: active.uid,
      });
      expect(JSON.stringify([active, after, edited])).not.toContain(e.id);
      advance(2);
      expect((await call(hold)).status).toBe(404);
    });
    it("keeps default links single-use and scopes date-only defaults to the explicit API revision", async () => {
      const e = await post("!event-types", event);
      const base = "!event-types/" + e.id + "/private-links";
      const single = await post(base, { expiresAt: expiry });
      expect(single.maxUsageCount).toBe(1);
      const timed = await post(base, { expiresAt: expiry }, v);
      expect(timed).toMatchObject({
        eventTypeId: e.id,
        linkId: timed.id,
        bookingUrl: "http://127.0.0.1:4268/calendar/i/" + timed.id,
        maxUsageCount: -1,
        isExpired: false,
        usageCount: 0,
        version: 1,
      });
      await post("bookings", {
        privateLinkId: timed.id,
        attendee: booking(e.id).attendee,
        start: first,
      });
      const latest = (await ok(base)).find((l) => l.id === timed.id);
      expect(latest).toMatchObject({
        linkId: timed.id,
        usageCount: 1,
        isExpired: false,
        version: 2,
      });
      const url = base + "/" + timed.id;
      for (const method of ["PATCH", "DELETE"])
        expect((await call(url, method, {}, { "if-match": "1" })).status).toBe(412);
      const close = { ...proof(), "if-match": "2" };
      const edited = await ok(url, "PATCH", { maxUsageCount: 1 }, close);
      expect(await ok(url, "PATCH", { maxUsageCount: 1 }, close)).toEqual(edited);
      expect(edited).toMatchObject({ usageCount: 1, isExpired: true, version: 3 });
      expect((await call("i/" + timed.id)).status).toBe(410);
      const gone = await ok(url, "DELETE", {}, { "if-match": "3" });
      expect(gone.linkId).toBe(timed.id);
      advance(7);
      expect((await ok(base))[0]).toMatchObject({ id: single.id, isExpired: true, usageCount: 0 });
    });
    it("replays one alias save after a lost response but never reissues an edited or revoked URL", async () => {
      const e = await post("!event-types", event);
      const base = "!event-types/" + e.id + "/private-links";
      const key = proof(),
        create = { maxUsageCount: 2 };
      const a = await post(base, create, key);
      expect(await post(base, create, key)).toEqual(a);
      expect(await ok(base)).toHaveLength(1);
      expect((await call("!invites/recovery", "GET", undefined, key)).status).toBe(404);
      expect((await call(base, "POST", { maxUsageCount: 1 }, key)).status).toBe(409);
      const update = base + "/" + a.id,
        edit = { expiresAt: expiry };
      const headers = { ...proof(), "if-match": String(a.version) };
      const b = await ok(update, "PATCH", edit, headers);
      expect(await ok(update, "PATCH", edit, headers)).toEqual(b);
      expect((await call(base, "POST", create, key)).status).toBe(409);
      await ok(update, "DELETE");
      expect((await call(base, "POST", create, key)).status).toBe(410);
      expect(await ok(base)).toEqual([]);
    });
    it("never widens an offer of specific starts with a deadline", async () => {
      const e = await post("!event-types", event);
      const base = "!event-types/" + e.id + "/private-links";
      const offered = await post(
        base,
        { expiresAt: expiry, timeOptions: { starts: [first, next], lengthInMinutes: 30 } },
        v,
      );
      expect(offered.maxUsageCount).toBe(1);
      await post("bookings", {
        privateLinkId: offered.id,
        attendee: booking(e.id).attendee,
        start: next,
      });
      expect((await ok(base))[0]).toMatchObject({ isExpired: true, version: 2 });
    });
  });
  describe("interrupted time selection", () => {
    it("uses the same hold and initial deadline across retries while reporting the current server time", async () => {
      const e = await makeInvite();
      const key = proof();
      const headers = { ...key, "if-match": String(e.version) };
      const body = { eventTypeId: e.id, slotStart: first };
      const [a, b] = await Promise.all([post(path, body, headers), post(path, body, headers)]);
      expect(b).toEqual(a);
      expect(a).toEqual({
        uid: expect.any(String),
        reservationUid: a.uid,
        reservationUntil: a.expiresAt,
        reservationDuration: 5,
        eventTypeId: e.id,
        slotStart: first,
        slotEnd: a.end,
        slotDuration: 30,
        start: first,
        end: "2027-01-04T16:30:00.000Z",
        expiresAt: "2027-01-01T00:05:00.000Z",
        serverTime: "2027-01-01T00:00:00.000Z",
        reference: e.id,
        holdVersion: 1,
      });
      advance(2);
      const expected = { ...a, serverTime: "2027-01-01T00:02:00.000Z" };
      expect(await post(path, { slotStart: first, eventTypeId: e.id }, headers)).toEqual(expected);
      expect(await ok(path + "/" + a.uid)).toEqual(expected);
      expect(await ok(lookup(e.id), "GET", undefined, key)).toEqual(expected);
      expect((await call(path, "POST", body, key)).status).toBe(409);
      expect((await call(path, "POST", { ...body, slotStart: next }, headers)).status).toBe(409);
      expect((await call(path, "POST", { ...body, reservationDuration: 10 }, headers)).status).toBe(
        409,
      );
      for (const test of [{}, proof(), { "idempotency-key": "invalid" }]) {
        expect((await call(lookup(e.id), "GET", undefined, test)).status).toBe(404);
      }
      expect((await call(path, "GET", undefined, key)).status).toBe(404);
      expect((await call(lookup(crypto.randomUUID()), "GET", undefined, key)).status).toBe(404);
      expect(
        (await call(path, "POST", { ...body, slotStart: next }, { "idempotency-key": "invalid" }))
          .status,
      ).toBe(422);
      expect((await call(path, "POST", body, proof())).status).toBe(409);
      const projections = JSON.stringify([
        await ok("!workspace"),
        await ok("i/" + e.id),
        await ok("!invites/" + e.id + "/status"),
      ]);
      expect(projections).not.toContain(key["idempotency-key"]);
      expect(projections).not.toContain(a.uid);
      expect(JSON.parse(projections)[0]).not.toHaveProperty("holdRequests");
      advance(3);
      expect((await call(lookup(e.id), "GET", undefined, key)).status).toBe(404);
      expect((await call(path, "POST", body, headers)).status).toBe(409);
      const stale = await call("bookings", "POST", { ...booking(e.id), reservationUid: a.uid });
      expect(stale.status).toBe(409);
      expect((await stale.json()).error.code).toBe("reservation_expired");
      const fresh = await post(path, body, proof());
      expect(fresh.uid).not.toBe(a.uid);
    });
    it("does not replace a moved or released hold through a stale request", async () => {
      const e = await makeInvite(),
        body = { eventTypeId: e.id, slotStart: first },
        header = proof();
      const h = await post(path, body, header);
      const moved = await ok(path + "/" + h.uid, "PATCH", { ...body, slotStart: next });
      expect(moved.start).toBe(next);
      expect((await call(path, "POST", body, header)).status).toBe(409);
      expect((await call(lookup(e.id), "GET", undefined, header)).status).toBe(404);
      const otherKey = proof(),
        second = await post(path, body, otherKey);
      await ok(path + "/" + second.uid, "DELETE");
      expect((await call(path, "POST", body, otherKey)).status).toBe(409);
      expect((await call(lookup(e.id), "GET", undefined, otherKey)).status).toBe(404);
      expect((await ok("i/" + e.id)).options.map((x) => x.start)).toEqual([first]);
      expect((await ok(path + "/" + h.uid)).start).toBe(next);
    });
    it("moves a hold atomically, rejects stale switch and release requests, and retains the original on conflict", async () => {
      const third = "2027-01-06T16:00:00.000Z";
      const e = await makeInvite({ options: [first, next, third] });
      const body = { eventTypeId: e.id, slotStart: first };
      const a = await post(path, body);
      const other = await post(path, { ...body, slotStart: next });
      const url = path + "/" + a.uid;
      const expected = { "x-anveio-hold-version": String(a.holdVersion) };
      const swap = (slotStart, headers = expected) =>
        call(url, "PATCH", { ...body, slotStart }, headers);
      expect((await swap(next)).status).toBe(409);
      expect(await ok(url)).toEqual(a);
      expect((await swap(third, { ...expected, "if-match": "99" })).status).toBe(412);
      expect(await ok(url)).toEqual(a);
      await ok(path + "/" + other.uid, "DELETE");
      const results = await Promise.all([swap(next), swap(third)]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 412]);
      const active = await ok(url);
      expect(active).toMatchObject({ uid: a.uid, holdVersion: 2 });
      expect([next, third]).toContain(active.start);
      expect((await call(url, "DELETE", undefined, expected)).status).toBe(412);
      expect((await swap(first)).status).toBe(412);
      expect(await ok(url)).toEqual(active);
      expect(
        (await call("bookings", "POST", { ...booking(e.id), reservationUid: a.uid })).status,
      ).toBe(409);
      expect((await ok("i/" + e.id)).options.map((x) => x.start)).toContain(first);
      await ok(url, "DELETE", undefined, { "x-anveio-hold-version": "2" });
      expect((await ok("i/" + e.id)).options).toHaveLength(3);
    });
    it("ties a private hold to the alias and retires the attempt on confirmation", async () => {
      const e = await post("!event-types", { ...event, hidden: true });
      const alias = await post("!event-types/" + e.id + "/private-links", {});
      const key = proof();
      const h = await post(path, { privateLinkId: alias.id, slotStart: first }, key);
      expect((await call(lookup(e.id), "GET", undefined, key)).status).toBe(404);
      expect(await ok(lookup(alias.id), "GET", undefined, key)).toEqual(h);
      await post("bookings", {
        privateLinkId: alias.id,
        attendee: booking(e.id).attendee,
        start: first,
        reservationUid: h.uid,
      });
      expect((await call(lookup(alias.id), "GET", undefined, key)).status).toBe(404);
      expect(JSON.stringify(h)).not.toContain(e.id);
    });
  });
}
export async function holdPostgres({ a, b, request, first, ok, call }) {
  const e = await ok("!invites", "POST", request, {}, a);
  const key = proof(),
    body = { eventTypeId: e.id, slotStart: first };
  const simultaneous = await Promise.all(
    [a, b, a, b].map((env) => ok(path, "POST", body, key, env)),
  );
  const held = simultaneous[0];
  expect(new Set(simultaneous.map((x) => x.uid)).size).toBe(1);
  expect(await ok(lookup(e.id), "GET", undefined, key, b)).toEqual(held);
  await ok(path + "/" + held.uid, "DELETE", undefined, {}, a);
  expect((await call(path, "POST", body, key, b)).status).toBe(409);
  expect((await call(lookup(e.id), "GET", undefined, key, a)).status).toBe(404);
  await ok("!invites/" + e.id, "DELETE", undefined, {}, a);
}
