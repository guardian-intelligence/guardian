import { describe, it, expect } from "vitest";

export default function alternativesCases({
  call,
  ok,
  post,
  makeInvite,
  first,
  booking,
  event,
  setNow,
}) {
  const path = (id) => "i/" + id + "/alternatives";
  const view = (id) => "!invites/" + id + "/status";
  const match = (e) => ({ "If-Match": String(e.version) });
  const a = "2027-01-12T16:14:00.000Z",
    b = "2027-01-12T21:19:00.000Z";
  const suggestion = { starts: [a, b], timeZone: "Asia/Kathmandu" };
  const changes = "!me/activity";
  describe("one-off alternatives", () => {
    it("keeps guest suggestions private, advisory, and safe to retry, even after the owner reads one", async () => {
      const invite = await makeInvite();
      const headers = match(invite),
        url = path(invite.id);
      const before = await ok("i/" + invite.id);
      const version = await ok("!workspace/revision");
      // Existing conflict is private. A guest may suggest it but may not learn the verdict.
      await post("!busy", { title: "Dentist", start: a, end: "2027-01-12T16:24:00.000Z" });
      expect(await post(url, suggestion, headers)).toEqual({ received: true });
      expect(await ok("i/" + invite.id)).toEqual(before);
      expect(await ok("!workspace/revision")).toBe(version);
      expect((await call(url)).ok).toBe(false);
      expect((await call(view(invite.id).slice(1))).status).toBe(401);
      const status = await ok(view(invite.id));
      expect(status.alternatives).toMatchObject([
        { ...suggestion, version: invite.version, eventTypeId: invite.id },
      ]);
      expect(status.options.map((o) => o.start)).toEqual(invite.options);
      expect((await ok("!workspace?edit=" + invite.id)).alternatives).toEqual(status.alternatives);
      for (const p of [
        "!workspace",
        "!workspace?view=summary",
        "!workspace?view=links",
        "!workspace?view=composer",
        "!invites",
        changes,
        "public/anveio",
      ]) {
        const data = await ok(p);
        expect(JSON.stringify(data)).not.toContain(b);
      }
      const { items, unread } = await ok(changes);
      expect(unread).toBe(1);
      expect(items[0]).toMatchObject({
        eventTypeId: invite.id,
        kind: "alternatives",
        action: "suggested",
      });
      const { id, version: rev } = items[0];
      await ok(changes, "PATCH", { seen: [{ id, version: rev }] });
      expect(
        await post(url, { ...suggestion, starts: [b, "2027-01-12T11:14:00-05:00"] }, headers),
      ).toEqual({ received: true });
      expect((await ok(changes)).unread).toBe(0);
      expect((await ok(view(invite.id))).alternatives).toHaveLength(1);
      // No new holds, no change to the guest's original choices.
      expect((await call("!invites", "POST", { ...event, options: [first] })).status).toBe(409);
      await makeInvite({ options: [b] });
      expect((await call("bookings", "POST", booking(invite.id, b))).ok).toBe(false);
      expect((await post("bookings", booking(invite.id))).start).toBe(first);
      expect((await call(url, "POST", suggestion, headers)).status).toBe(410);
      expect((await ok(view(invite.id))).alternatives).toBeUndefined();
      expect((await ok(changes)).items.every((i) => i.kind !== "alternatives")).toBe(true);
    });
    it("binds suggestions to the reviewed invitation, clears on replacement and rejects aliases", async () => {
      const e = await makeInvite();
      const submit = path(e.id);
      for (const headers of [{}, { "If-Match": "0" }, { "If-Match": '""1""' }])
        expect((await call(submit, "POST", suggestion, headers)).status).toBe(412);
      await post(submit, suggestion, match(e));
      const update = await ok("!invites/" + e.id, "PATCH", { options: [a] }, match(e));
      expect((await ok(changes)).total).toBe(0);
      expect((await ok(view(e.id))).alternatives).toBeUndefined();
      expect((await call(submit, "POST", suggestion, match(e))).status).toBe(412);
      expect((await ok("i/" + e.id)).options.map((slot) => slot.start)).toEqual([a]);
      await post(submit, { ...suggestion, starts: [b] }, match(update));
      await ok("!invites/" + e.id, "PATCH", { enabled: false }, match(update));
      expect((await call(submit, "POST", suggestion, match(update))).status).toBe(410);
      expect((await ok(changes)).unread).toBe(0);
      const reusable = await post("!event-types", { ...event, slug: "review" });
      const alias = await post("!event-types/" + reusable.id + "/private-links", {});
      for (const id of [reusable.id, alias.id, crypto.randomUUID()])
        expect((await call(path(id), "POST", suggestion, match(e))).status).toBe(404);
    });
    it("limits each open invite to three anonymous sets, rejects malformed submissions and expires old data", async () => {
      const e = await makeInvite({ options: ["2027-04-03T10:00:00.000Z"] });
      const url = path(e.id),
        headers = match(e);
      for (const invalid of [
        { name: "Guest" },
        { timeZone: "Moon" },
        { note: "Call me" },
        { starts: [] },
        { starts: [a, a] },
        { starts: [a, b, first, "2027-04-01T01:00:00Z"] },
        { starts: ["2027-01-05T11:34:42Z"] },
        { starts: ["2026-12-30T09:00:00Z"] },
        { starts: ["2028-01-08T09:00:00Z"] },
      ])
        expect((await call(url, "POST", { ...suggestion, ...invalid }, headers)).status).toBe(422);
      expect((await call(url + "?name=private", "POST", suggestion, headers)).status).toBe(422);
      const entry = (n) => ({ starts: ["2027-03-0" + n + "T11:20:00Z"], timeZone: "UTC" });
      for (const n of [1, 2, 3]) await post(url, entry(n), headers);
      expect((await call(url, "POST", entry(4), headers)).status).toBe(429);
      await post(url, entry(2), headers);
      expect((await ok(changes)).unread).toBe(3);
      setNow("2027-01-31T00:01:00Z");
      expect((await ok(changes)).unread).toBe(0);
      expect((await ok(view(e.id))).alternatives).toBeUndefined();
      await post(url, entry(4), headers);
      expect((await ok(view(e.id))).alternatives).toHaveLength(1);
      setNow("2027-03-05T10:00:00Z");
      expect((await ok(changes)).unread).toBe(0);
    });
  });
}

export async function alternativesPostgres({ a, b, request, ok, call }) {
  const e = await ok("!invites", "POST", request, {}, a);
  const endpoint = "i/" + e.id + "/alternatives";
  const owner = "!invites/" + e.id;
  const version = { "if-match": String(e.version) };
  const submit = (i) =>
    call(
      endpoint,
      "POST",
      { timeZone: "UTC", starts: ["2027-02-0" + i + "T08:00:00.000Z"] },
      version,
      i % 2 ? a : b,
    );
  const replay = await Promise.all([
    submit(1),
    call(endpoint, "POST", { timeZone: "UTC", starts: ["2027-02-01T08:00:00Z"] }, version, b),
  ]);
  expect(replay.map((res) => res.status)).toEqual([200, 200]);
  const results = await Promise.all([2, 3, 4, 5, 6, 7, 8, 9].map(submit));
  expect(results.filter((r) => r.status === 200)).toHaveLength(2);
  expect(results.filter((r) => r.status === 429)).toHaveLength(6);
  const status = async (db) => ok(owner + "/status", "GET", undefined, {}, db);
  expect((await status(a)).alternatives).toHaveLength(3);
  expect(await status(a)).toEqual(await status(b));
  const latest = await ok(owner, "PATCH", { title: "Updated" }, version, b);
  expect((await submit(1)).status).toBe(412);
  expect((await status(a)).alternatives).toBeUndefined();
  await ok(owner, "DELETE", undefined, { "if-match": String(latest.version) }, a);
}
