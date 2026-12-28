import { describe, it, expect } from "vitest";
const path = "!me/invite-draft";
const version = (n) => ({ "If-Match": String(n) });
const draftOf = (invitation) => ({
  invitation: { organizerName: "Robin", holdOptions: true, ...invitation },
  day: "2027-01-04",
  h24: true,
  comparison: "Europe/Paris",
});

export default function draftCases({ call, ok, post, makeInvite, request, first, next, advance }) {
  const payload = draftOf({
    ...request,
    title: "Private draft",
    location: "Quiet room 4",
    hideLocation: true,
    bookingFields: [{ type: "text", slug: "context", label: "Private question" }],
  });
  describe("private one-off draft", () => {
    it("keeps the unfinished meeting off public pages, link lists, search and available times", async () => {
      const composer = "!workspace?view=composer";
      const current = await ok(composer);
      expect(await ok(path)).toEqual({ version: 0, draft: null });
      for (const method of ["GET", "PUT", "DELETE"])
        expect(
          (await call(path.slice(1), method, method === "PUT" ? payload : undefined, version(0)))
            .status,
        ).toBe(401);
      const one = await ok(path, "PUT", payload, version(0));
      expect(one).toMatchObject({
        version: 1,
        draft: {
          contents: payload,
          savedAt: "2027-01-01T00:00:00.000Z",
          deleteAfter: "2027-01-31T00:00:00.000Z",
        },
      });
      expect(await ok(path)).toEqual(one);
      expect(await ok(composer)).toEqual({
        ...current,
        savedDraft: { version: 1, available: true },
      });
      const lookup = await ok("!workspace/search", "POST", { search: "Private draft" });
      expect(lookup.totalLinks).toBe(0);
      for (const source of [
        "!workspace",
        "!workspace?view=summary",
        "!workspace?view=setup",
        "!invites",
        "!event-types",
        "public/anveio",
        "!me",
        "!me/activity",
        "!invites/availability/open",
      ]) {
        const row = JSON.stringify(await ok(source));
        expect(row).not.toMatch(/Private draft|Quiet room|Private question|savedDraft/);
      }
      const [check] = await ok("!invites/availability?lengthInMinutes=30&start=" + first);
      expect(check.available).toBe(true);
      const outside = await makeInvite();
      expect(await ok(path)).toEqual(one);
      expect(JSON.stringify(await ok("!workspace?edit=" + outside.id))).not.toContain("savedDraft");
      const publish = { ...one.draft.contents.invitation, draftVersion: one.version };
      expect((await call("!invites", "POST", publish)).status).toBe(409);
      expect(await ok(path)).toEqual(one);
      expect((await ok("!invites")).map((x) => x.id)).toEqual([outside.id]);
      await ok("!invites/" + outside.id, "DELETE");
      const key = { "idempotency-key": crypto.randomUUID() };
      const created = await post("!invites", publish, key);
      expect(await ok(path)).toEqual({ version: 2, draft: null });
      expect(created).not.toHaveProperty("draftVersion");
      expect(await ok("i/" + created.id)).toMatchObject({
        title: "Private draft",
        location: "Provided after confirmation",
      });
      const newer = await ok(path, "PUT", { ...payload, h24: false }, version(2));
      expect(await post("!invites", publish, key)).toEqual(created);
      expect((await call("!invites", "POST", publish)).status).toBe(412);
      expect(await ok(path)).toEqual(newer);
    });
    it("rejects mismatched revisions and makes an identical retry harmless", async () => {
      expect((await call(path, "PUT", payload)).status).toBe(412);
      expect((await call(path, "PUT", payload, version("0x0"))).status).toBe(412);
      const saved = await ok(path, "PUT", payload, version(0));
      advance(1);
      expect(await ok(path, "PUT", payload, version(0))).toEqual(saved);
      expect(await ok(path, "PUT", payload, version('"1"'))).toEqual(saved);
      expect((await call(path, "PUT", { ...payload, h24: false }, version(0))).status).toBe(412);
      expect((await call(path, "DELETE", undefined, version(0))).status).toBe(412);
      const empty = draftOf({ ...request, title: "", organizerName: "", options: [] });
      expect(await ok(path, "PUT", empty, version(1))).toMatchObject({
        version: 2,
        draft: { contents: empty },
      });
      expect((await call("!invites", "POST", { ...request, draftVersion: 1 })).status).toBe(412);
      expect(
        (await call("!invites", "POST", { ...request, draftVersion: 2, options: [] })).status,
      ).toBe(422);
      expect((await call("!event-types", "POST", { ...request, draftVersion: 2 })).status).toBe(
        422,
      );
      expect(await ok("!invites")).toHaveLength(0);
      const removed = await ok(path, "DELETE", undefined, version(2));
      expect(removed).toEqual({ version: 3, draft: null });
      expect(await ok(path, "DELETE", undefined, version(2))).toEqual(removed);
      expect((await call(path, "PUT", payload, version(0))).status).toBe(412);
      expect((await call("!invites", "POST", { ...request, draftVersion: 3 })).status).toBe(412);
    });
    it("limits the draft to the editable organizer fields", async () => {
      for (const value of [
        { ...payload, comparison: "Invalid/Place" },
        { ...payload, day: "2027-02-29" },
        { ...payload, guests: ["extra@example.test"] },
        ...[
          { options: [first, first] },
          { options: [next, next, first, first] },
          { options: ["2027-01-04T16:00:01Z"] },
          { title: "bad\nname" },
          { lengthInMinutes: 0 },
          { systemFields: [{ field: "email", hidden: true }] },
          { bookingFields: [{ slug: "name", type: "text", label: "Name" }] },
          { attendee: { name: "Person" } },
          { privateNote: "note" },
          { teamId: crypto.randomUUID() },
          { afterEventBuffer: 1800 },
        ].map((extra) => ({ ...payload, invitation: { ...payload.invitation, ...extra } })),
      ]) {
        expect((await call(path, "PUT", value, version(0))).status, JSON.stringify(value)).toBe(
          422,
        );
      }
      expect(await ok(path)).toEqual({ version: 0, draft: null });
    });
    it("keeps stale times as draft choices, then expires the contents and preserves a revision", async () => {
      const active = await ok(path, "PUT", payload, version(0));
      advance(30 * 1440 - 1);
      expect(await ok(path)).toEqual(active);
      expect((await call("!invites", "POST", { ...request, draftVersion: 1 })).status).toBe(422);
      expect(await ok(path)).toEqual(active);
      advance(1);
      expect(await ok(path)).toEqual({ version: 2, draft: null });
      expect((await ok("!workspace?view=composer")).savedDraft).toEqual({
        version: 2,
        available: false,
      });
      expect((await call(path, "PUT", payload, version(1))).status).toBe(412);
      await ok("!me", "PATCH", { bio: "Changed" });
      expect(await ok(path)).toEqual({ version: 2, draft: null });
      expect((await ok(path, "PUT", payload, version(2))).version).toBe(3);
    });
  });
}
export async function draftPostgres({ a, b, ok, call, request }) {
  const contents = draftOf(request);
  const writes = await Promise.all(
    [a, b].map((env, i) => call(path, "PUT", { ...contents, h24: !!i }, version(0), env)),
  );
  expect(writes.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 412]);
  const active = await ok(path, "GET", undefined, {}, a);
  expect(active.version).toBe(1);
  expect(await ok(path, "GET", undefined, {}, b)).toEqual(active);
  // Neither invite would hold the other's choices. The private draft
  // revision alone must prevent a duplicate publication across workers.
  const creates = await Promise.all(
    [a, b].map((env) =>
      call("!invites", "POST", { ...request, holdOptions: false, draftVersion: 1 }, {}, env),
    ),
  );
  expect(creates.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 412]);
  const published = (await creates.find((r) => r.status === 201).json()).data;
  expect(await ok(path, "GET", undefined, {}, b)).toEqual({ version: 2, draft: null });
  await ok("!invites/" + published.id, "DELETE", undefined, {}, a);
}
