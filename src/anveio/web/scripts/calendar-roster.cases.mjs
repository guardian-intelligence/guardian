import { describe, expect, it } from "vitest";
export default function rosterCases({ call, ok, post, booking, first, next, event, setNow }) {
  async function scene() {
    const scheduleId = (await ok("!schedules/default")).id;
    const host = (name) => post("!hosts", { name, scheduleId });
    const a = await host("Aster"),
      b = await host("Bee"),
      other = await host("Else");
    const team = await post("!organizations/local/teams", {
      name: "Aperture",
      hostIds: [a.id, b.id],
    });
    const path = "!teams/" + team.id;
    const data = {
      title: "Talk",
      startTime: first,
      endTime: "2027-01-04T17:00:00Z",
      timeZone: "UTC",
      hosts: [{ userId: a.id }],
    };
    return { a, b, other, team, path, events: path + "/events", data };
  }
  describe("fixed event rosters", () => {
    it("keeps the creator first and checks team membership, listings, candidate search and typed cursors", async () => {
      const { a, b, team, other, path, events, data } = await scene();
      expect((await call(events.slice(1))).status).toBe(401);
      expect((await call("!events", "POST", data)).status).toBe(422);
      expect((await call(events, "POST", { ...data, hosts: [{ userId: other.id }] })).status).toBe(
        422,
      );
      const personal = await post("!events", { ...data, title: "Panel", hosts: [] });
      expect((await call("!events/" + personal.id + "/host-candidates")).status).toBe(422);
      const draft = await post(events, {
        ...data,
        hosts: [{ userId: b.id }, { userId: "owner" }, { userId: a.id }],
      });
      expect(draft.hosts.map((h) => h.userId)).toEqual(["owner", b.id, a.id]);
      const route = "!events/" + draft.id,
        candidates = route + "/host-candidates";
      expect(await ok(candidates + "?search=StER")).toEqual([{ userId: a.id, name: a.name }]);
      const page = await (await call(candidates + "?limit=1")).json();
      expect(await ok(candidates + "?cursor=" + page.pagination.nextCursor)).toEqual([
        { name: b.name, userId: b.id },
      ]);
      expect((await call(path, "PATCH", { hostIds: [a.id] })).status).toBe(409);
      expect((await call(path, "DELETE")).status).toBe(409);
      expect(await ok(events + "?status=draft&slug=talk")).toHaveLength(1);
      const later = await post(events, {
        ...data,
        title: "Tour",
        startTime: next,
        endTime: "2027-01-05T17:00:00Z",
      });
      const firstPage = await (await call(events + "?status=draft&limit=1")).json();
      expect(firstPage.data[0].id).toBe(draft.id);
      const cursor = firstPage.pagination.nextCursor;
      expect((await ok(events + "?status=draft&cursor=" + cursor))[0].id).toBe(later.id);
      expect((await call(events + "?status=past&cursor=" + cursor)).status).toBe(400);
      await post(route + "/publish", {});
      expect((await ok("upcoming/" + team.slug))[0]).toMatchObject({
        slug: draft.slug,
        hosts: [expect.anything(), { name: b.name }, { name: a.name }],
        organizer: { name: team.name },
      });
      expect(await ok("upcoming/anveio")).toEqual([]);
      expect(JSON.stringify(await ok("e/talk"))).not.toContain(a.id);
      await ok(route, "PATCH", {
        hosts: [{ userId: b.id }],
        visibility: "UNLISTED",
        showPresentedBy: false,
      });
      expect(await ok("upcoming/" + team.slug)).toEqual([]);
      expect((await ok("e/talk")).hosts).toEqual([]);
      await post(route + "/cancel", {});
      expect(await ok(events + "?status=upcoming")).toHaveLength(1);
      setNow(first);
      expect(await ok(events + "?status=past")).toHaveLength(1);
    });
    it("checks host absences and reservations on publish, skips busy people and validates roster edits atomically", async () => {
      const { a, b, path, events, data } = await scene();
      const away = path + "/users/" + a.id + "/ooo";
      const absence = await post(away, { start: first, end: data.endTime, reason: "travel" });
      const draft = await post(events, data),
        route = "!events/" + draft.id;
      expect((await call(route + "/publish", "POST", {})).status).toBe(409);
      await ok(away + "/" + absence.id, "DELETE");
      const solo = await post(path + "/event-types", {
        ...event,
        slug: "solo",
        schedulingType: "collective",
        hosts: [{ userId: a.id }],
        showOptimizedSlots: true,
      });
      const hold = await post("slots/reservations", { eventTypeId: solo.id, slotStart: first });
      expect((await call(route + "/publish", "POST", {})).status).toBe(409);
      await ok("slots/reservations/" + hold.uid, "DELETE");
      await post(route + "/publish", {});
      expect((await call("bookings", "POST", booking(solo.id))).status).toBe(409);
      const choices = await ok(
        "slots?eventTypeId=" + solo.id + "&start=2027-01-04&end=2027-01-05&timeZone=UTC",
      );
      expect(JSON.stringify(choices)).not.toContain(first);
      const link = await post(path + "/event-types", {
        ...event,
        slug: "visitor",
        schedulingType: "roundRobin",
        assignAllTeamMembers: true,
      });
      const receipt = await post("bookings", booking(link.id));
      expect(receipt.hostNames).toEqual(["Bee"]);
      expect((await call(route, "PATCH", { hosts: [{ userId: b.id }] })).status).toBe(409);
      expect((await ok(route)).hosts[1].userId).toEqual(a.id);
      await post(route + "/cancel", {});
      expect((await post("bookings", booking(solo.id))).hostNames).toEqual(["Aster"]);
    });
    it("keeps co-host drafts private, refreshes in place, rejects stale ordering and creates no access links", async () => {
      const { events, data } = await scene();
      const e = await post(events, data),
        page = "!events/" + e.id,
        base = page + "/co-hosts";
      expect((await call(base.slice(1), "POST", { email: "x@example.test" })).status).toBe(401);
      const a = await post(base, { email: "A@example.test" }),
        b = await post(base, { email: "b@example.test" });
      expect(a.status).toBe("DRAFT");
      expect((await post(base, { email: "a@example.test" })).id).toBe(a.id);
      expect((await ok(base)).map((r) => r.id)).toEqual([a.id, b.id]);
      for (const coHostIds of [[a.id], [a.id, a.id], [a.id, e.id]]) {
        expect((await call(base + "/order", "PATCH", { coHostIds })).status).toBe(400);
      }
      expect(
        (await ok(base + "/order", "PATCH", { coHostIds: [b.id, a.id] })).map((x) => x.id),
      ).toEqual([b.id, a.id]);
      expect((await call(base + "/" + a.id, "DELETE", {}, { "if-match": "1" })).status).toBe(412);
      await ok(base + "/" + a.id, "DELETE");
      expect(await ok(base)).toEqual([b]);
      await post(page + "/publish", {});
      expect(JSON.stringify(await ok("e/talk"))).not.toContain(b.email);
      expect(Object.keys(b).sort()).toEqual(["email", "id", "status", "updatedAt"]);
    });
  });
}
