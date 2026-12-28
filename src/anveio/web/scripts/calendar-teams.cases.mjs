import { describe, it, expect } from "vitest";
export default function teamCases({ call, ok, post, event, first, next, booking }) {
  const org = "!organizations/local/teams";
  const time = (t) => "2027-01-04T" + t + ":00.000Z";
  async function setup() {
    const scheduleId = (await ok("!schedules/default")).id;
    const create = (name, extra = {}) => post("!hosts", { name, scheduleId, ...extra });
    const a = await create("Mina", { bookingLimitsCount: { day: 3 } });
    const b = await create("Jules");
    const c = await create("Bao");
    const team = await post(org, { name: "Product design", hostIds: [a.id, b.id, c.id] });
    const path = "!teams/" + team.id;
    const links = path + "/event-types";
    const add = (slug, fields = {}) =>
      post(links, {
        ...event,
        slug,
        schedulingType: "roundRobin",
        assignAllTeamMembers: true,
        ...fields,
      });
    return { a, b, c, path, links, add, create, team, scheduleId };
  }
  describe("local scheduling teams", () => {
    it("binds listings and nested resources to their team, with one workspace and no login, invitation or access changes", async () => {
      const { team, a, b, c, path, links, add, scheduleId } = await setup();
      const full = org + "/" + team.id;
      expect((await call("teams")).status).toBe(401);
      expect((await call("!organizations/other/teams")).status).toBe(404);
      expect((await ok(org + "/me"))[0].id).toBe(team.id);
      expect(await ok(org)).toEqual(await ok("!teams"));
      expect(await ok(path)).toEqual(await ok(full));
      expect((await ok(full, "PATCH", { bio: "Portfolio critiques" })).version).toBe(2);
      expect((await ok(path, "PATCH", { name: "Studio" })).version).toBe(3);
      expect((await call("!me", "PATCH", { username: team.slug })).status).toBe(409);
      expect((await call(org, "POST", { name: "Anveio" })).status).toBe(409);
      expect((await call("!hosts/" + a.id, "DELETE")).status).toBe(409);
      const separate = await post(org, { name: "Engineering", hostIds: [b.id, c.id] });
      const foreign = "!teams/" + separate.id;
      expect(
        (
          await call(foreign + "/event-types", "POST", {
            ...event,
            slug: "other",
            schedulingType: "collective",
            hosts: [{ userId: a.id }],
          })
        ).status,
      ).toBe(422);
      const e = await add("review", { schedulingType: "collective" });
      const key = links + "/" + e.id;
      expect((await ok(key)).hosts).toHaveLength(3);
      expect((await ok(links + "?eventSlug=review"))[0].id).toBe(e.id);
      expect((await call(foreign + "/event-types/" + e.id, "DELETE")).status).toBe(404);
      expect((await call(foreign + "/event-types/" + e.id + "/booking-fields")).status).toBe(404);
      expect((await ok(key, "PATCH", { title: "Portfolio review" })).title).toBe(
        "Portfolio review",
      );
      expect((await ok("public/anveio")).events).toHaveLength(0);
      expect((await call("public/anveio/review")).status).toBe(404);
      const page = await ok("public/product-design");
      expect(page.events[0].organizerName).toBe("Studio");
      expect(page.events[0].slug).toBe("review");
      expect(JSON.stringify(page)).not.toContain(a.id);
      expect((await ok("public/product-design/review")).username).toBe(team.slug);
      for (const base of [full, path]) {
        expect((await ok(base + "/schedules"))[0].id).toBe(scheduleId);
      }
      expect(await ok(full + "/users/" + a.id + "/schedules")).toHaveLength(1);
      expect((await call(full, "DELETE")).status).toBe(409);
      const byHost = await post("bookings", booking(e.id));
      expect(byHost.organizerName).toBe("Studio");
      expect(byHost).not.toHaveProperty("teamId");
      expect(byHost.hostNames).toHaveLength(3);
      expect((await ok(path + "/bookings"))[0].uid).toBe(byHost.uid);
      expect(await ok(foreign + "/bookings")).toHaveLength(0);
      await ok(foreign, "DELETE");
      const empty = await post(org, { name: "Empty" });
      await ok(org + "/" + empty.id, "DELETE");
      expect(await ok(org)).toHaveLength(1);
    });
    it("uses the same link for team field edits, descriptions, private URLs and isolated webhook previews", async () => {
      const { team, links, add } = await setup();
      const e = await add("panel");
      const link = links + "/" + e.id;
      const fields = link + "/booking-fields";
      const item = { type: "textarea", label: "Topic", slug: "topic" };
      await ok(fields, "PUT", { bookingFields: [item] });
      await post(fields, { bookingFields: [{ ...item, slug: "next" }] });
      await ok(fields, "PATCH", { bookingFields: [{ slug: "topic", required: true }] });
      expect((await ok(fields))[0].required).toBe(true);
      await ok(fields + "/topic", "DELETE");
      const text = link + "/calendar-invites";
      const rules = {
        host: { mode: "custom", template: "Team only" },
        guest: { mode: "custom", template: "Meet {HOST}" },
      };
      await ok(text, "PATCH", rules);
      expect(await ok(text)).toEqual(rules);
      const priv = org + "/" + team.id + "/event-types/" + e.id + "/private-links";
      const l = await post(priv, { maxUsageCount: 2 });
      await ok(priv + "/" + l.id, "PATCH", { maxUsageCount: 3 });
      expect((await ok(priv))[0].maxUsageCount).toBe(3);
      expect((await ok("i/" + l.id)).bookingFields[0].slug).toBe("next");
      await ok(priv + "/" + l.id, "DELETE");
      const hooks = link + "/webhooks";
      const w = await post(hooks, {
        subscriberUrl: "https://sample.example.test/test",
        active: true,
        triggers: ["BOOKING_CREATED"],
      });
      expect(await ok(hooks)).toHaveLength(1);
      await ok(hooks + "/" + w.id, "PATCH", { active: false });
      expect((await ok(hooks + "/" + w.id)).active).toBe(false);
      await ok(hooks + "/" + w.id, "DELETE");
      await ok(hooks, "DELETE");
      await ok(link, "DELETE");
      expect(await ok(links)).toHaveLength(0);
    });
    it("requires a fixed host in addition to a rotating host, including reassignment, holds and time off", async () => {
      const { a, b, c, team, path, add, create } = await setup();
      const e = await add("onsite", { hosts: [{ userId: c.id, mandatory: true }] });
      expect(e.hostIds).toEqual([a.id, b.id]);
      expect(e.fixedHostIds).toEqual([c.id]);
      const away = path + "/users/" + c.id + "/ooo";
      const saved = await post(away, {
        start: time("14:00"),
        end: time("15:00"),
        reason: "travel",
      });
      const hold = await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
      await ok(away + "/" + saved.id, "PATCH", { end: time("16:01") });
      expect((await ok(away))[0].end).toBe(time("16:01"));
      expect(
        (await call("bookings", "POST", { ...booking(e.id), reservationUid: hold.uid })).status,
      ).toBe(409);
      await ok("slots/reservations/" + hold.uid, "DELETE");
      const diag = await ok("!event-types/" + e.id + "/troubleshoot?start=" + first);
      expect(diag.available).toBe(false);
      expect(diag.hosts.find((x) => x.id === c.id).restrictions).toContain("AWAY");
      await ok(away + "/" + saved.id, "DELETE");
      const booked = await post("!bookings/with-host/" + a.id, booking(e.id));
      expect(booked.hostIds).toEqual([a.id, c.id]);
      await post("!bookings/" + booked.uid + "/reassign/" + b.id, {});
      const moved = await ok("!bookings/" + booked.uid);
      expect(moved.hostIds).toEqual([b.id, c.id]);
      expect(moved.hostNames).toEqual([b.name, c.name]);
      const added = await create("Orlando");
      await ok(path, "PATCH", { hostIds: [...team.hostIds, added.id] });
      expect((await ok("!event-types/" + e.id)).hostIds).toEqual([a.id, b.id, added.id]);
      expect((await call(path, "PATCH", { hostIds: [a.id, b.id] })).status).toBe(409);
    });

    it("enforces a shared limit, supports per-event allowances, clears host overrides and releases cancelled capacity", async () => {
      const { a, b, c, path, add } = await setup();
      const opts = {
        assignAllTeamMembers: false,
        hosts: [
          { userId: a.id, priority: "high" },
          { userId: b.id, weight: 2 },
          { userId: c.id, mandatory: true },
        ],
      };
      const x = await add("x", opts),
        y = await add("y", opts);
      const pools = path + "/booking-limit-pools";
      const settings = {
        name: "Interviews",
        eventTypeIds: [x.id, y.id],
        mode: "SHARED",
        perDay: 1,
        perWeek: 6,
      };
      const p = await post(pools, settings);
      const base = pools + "/" + p.id;
      expect((await ok(pools)).eventTypes).toHaveLength(2);
      expect((await call(pools, "POST", settings)).status).toBe(409);
      expect((await call(base, "PATCH", { perDay: null, perWeek: null })).status).toBe(422);
      expect((await call("!event-types/" + y.id, "DELETE")).status).toBe(409);
      const hosts = base + "/hosts",
        mine = hosts + "/" + a.id;
      expect((await ok(hosts)).map((h) => h.userId).sort((a, b) => a.localeCompare(b))).toEqual(
        [a.id, b.id].sort((a, b) => a.localeCompare(b)),
      );
      expect((await call(hosts + "/" + c.id, "PUT", { hostLimit: { perDay: 1 } })).status).toBe(
        404,
      );
      expect((await call(mine, "PATCH", { hostLimit: { perMonth: 1 } })).status).toBe(422);
      expect((await call(mine, "PATCH", { hostLimit: { perDay: 4 } })).status).toBe(422);
      const one = await post("bookings", booking(x.id, time("09:00")));
      expect(one.hostNames).toEqual([a.name, c.name]);
      const two = await post("bookings", booking(y.id, time("10:00")));
      expect(two.hostNames).toEqual([b.name, c.name]);
      expect((await call("bookings", "POST", booking(y.id, first))).status).toBe(409);
      const explain = await ok("!event-types/" + x.id + "/troubleshoot?start=" + first);
      expect(explain.hosts.find((h) => h.id === b.id).restrictions).toContain("POOL_LIMIT");
      expect(explain.hosts.find((h) => h.id === c.id).restrictions).not.toContain("POOL_LIMIT");
      const patch = await ok(mine, "PATCH", { hostLimit: { perDay: 2, perWeek: 4 } });
      expect(patch.effectiveLimit.perDay).toBe(2);
      const replace = await ok(mine, "PUT", { hostLimit: { perWeek: 5 } });
      expect(replace.effectiveLimit.perDay).toBe(1);
      expect(replace.hostLimit).toEqual({ perWeek: 5 });
      await ok(base, "PATCH", { mode: "PER_EVENT" });
      expect((await ok(hosts)).find((h) => h.userId === a.id).hostLimit.perWeek).toBe(5);
      expect((await post("bookings", booking(y.id, first))).hostNames).toEqual([a.name, c.name]);
      await ok(mine, "DELETE");
      await ok(base, "PATCH", { mode: "SHARED" });
      expect((await call("bookings", "POST", booking(x.id, time("11:00")))).status).toBe(409);
      await post("!bookings/" + two.uid + "/cancel", {});
      expect((await post("bookings", booking(x.id, time("11:00")))).hostNames).toEqual([
        b.name,
        c.name,
      ]);
      await ok(base, "DELETE");
      expect((await post("bookings", booking(y.id, time("12:00")))).hostNames).toEqual([
        a.name,
        c.name,
      ]);
      expect((await post("bookings", booking(y.id, time("13:00")))).hostNames).toEqual([
        b.name,
        c.name,
      ]);
      expect((await post("bookings", booking(y.id, next))).hostNames).toEqual([a.name, c.name]);
    });
    it("uses member schedules, applies team-day limits in the team zone, and keeps the public profile separate", async () => {
      const { a, b, path, add } = await setup();
      const late = await post("!schedules", {
        name: "Late",
        timeZone: "UTC",
        availability: [{ days: ["Monday"], startTime: "15:00", endTime: "17:00" }],
      });
      const collective = await add("together", {
        assignAllTeamMembers: false,
        schedulingType: "collective",
        hosts: [{ userId: a.id, scheduleId: late.id }, { userId: b.id }],
      });
      expect((await call("!schedules/" + late.id, "DELETE")).status).toBe(409);
      expect((await call("bookings", "POST", booking(collective.id, time("14:30")))).status).toBe(
        409,
      );
      await ok(path, "PATCH", { timeZone: "Asia/Tokyo", bookingLimits: { day: 1 } });
      const other = await add("different");
      await post("bookings", booking(other.id, time("14:30")));
      await post("bookings", booking(collective.id, time("15:00")));
      expect((await call("bookings", "POST", booking(other.id, first))).status).toBe(409);
      const reason = await ok("!event-types/" + other.id + "/troubleshoot?start=" + first);
      expect(reason.hosts.every((h) => h.restrictions.includes("TEAM_LIMIT"))).toBe(true);
      const personal = await post("!event-types", { ...event, slug: "personal-review" });
      expect((await post("bookings", booking(personal.id, first))).status).toBe("accepted");
    });
  });
}
