import * as v from "valibot";
import { teamSchema, absenceSchema, allHosts, type Team } from "./teamModel";
import { eventAdmin } from "./gatherings";
import { poolRoutes } from "./bookingPools";
import { type Call, checkVersion, unknown } from "./request";
import { searchBookings } from "./reports";
import { invalid, conflict, requireValue, parse } from "./errors";
import { configure, draft } from "./events";
import { idSchema, int, slugify, type CalendarState, type EventType } from "./model";
import { eventOutput } from "./questionRoutes";
import { catalog } from "./sequenceCatalog.server";
import { signal } from "./lifecycle";

type Admin = (s: CalendarState, req: Call) => unknown;
const priorities = ["lowest", "low", "medium", "high", "highest"] as const;
const hostChoices = v.pipe(
  v.array(
    v.strictObject({
      userId: idSchema,
      mandatory: v.optional(v.boolean(), false),
      weight: v.optional(int(1, 10000)),
      priority: v.optional(v.picklist(priorities)),
      scheduleId: v.optional(v.nullable(idSchema)),
    }),
  ),
  v.maxLength(100),
);
function inputForTeam(team: Team, body: Call["body"], event?: EventType) {
  const { teamId, hosts, schedulingType, ...data } = body;
  if (teamId !== undefined && teamId !== team.id) invalid("The team does not match.");
  if (schedulingType !== undefined && data.mode !== undefined && data.mode !== schedulingType)
    invalid("Choose a single scheduling type.");
  const mode = schedulingType ?? data.mode ?? event?.mode;
  if (mode !== "roundRobin" && mode !== "collective") invalid("Choose roundRobin or collective.");
  if (hosts !== undefined) {
    const items = parse(hostChoices, hosts);
    if (
      new Set(items.map((h) => h.userId)).size !== items.length ||
      items.some((h) => !team.hostIds.includes(h.userId))
    )
      invalid("Choose different hosts on this team.");
    if (
      data.hostIds !== undefined ||
      data.fixedHostIds !== undefined ||
      data.hostSettings !== undefined
    )
      invalid("Use either hosts or the Anveio host lists.");
    const all = data.assignAllTeamMembers ?? event?.assignAllTeamMembers;
    if (mode === "collective" && all && items.length)
      invalid("All hosts are already included in this collective.");
    const fixed =
      mode === "roundRobin" ? items.filter((h) => h.mandatory).map((h) => h.userId) : [];
    data.fixedHostIds = fixed;
    data.hostIds = items.filter((h) => !fixed.includes(h.userId)).map((h) => h.userId);
    data.hostSettings = items
      .filter((h) => !all || fixed.includes(h.userId))
      .map((h) => {
        const existing = event?.hostSettings?.find((x) => x.id === h.userId);
        return {
          id: h.userId,
          scheduleId: h.scheduleId === undefined ? existing?.scheduleId : h.scheduleId,
          priority: h.priority === undefined ? existing?.priority : priorities.indexOf(h.priority),
          weight: h.weight ?? existing?.weight,
        };
      });
  }
  if (data.options !== undefined) invalid("Use a reusable team event type.");
  return { ...data, mode, teamId: team.id };
}

function describeEvent(e: EventType) {
  return {
    ...e,
    schedulingType: e.mode,
    hosts: allHosts(e).map((userId) => {
      const cfg = e.hostSettings?.find((x) => x.id === userId);
      return {
        userId,
        mandatory: e.fixedHostIds?.includes(userId) ?? false,
        scheduleId: cfg?.scheduleId ?? null,
        ...(cfg?.priority !== undefined ? { priority: priorities[cfg.priority] } : {}),
        ...(cfg?.weight ? { weight: cfg.weight } : {}),
      };
    }),
  };
}
function teamEvents(s: CalendarState, team: Team, parts: string[], req: Call, admin: Admin) {
  const [id, sub, child, extra] = parts;
  if (extra) return unknown();
  const { method, q } = req;
  const events = s.events.filter((e) => e.teamId === team.id && !e.options);
  if (!id && method === "GET")
    return events
      .filter((e) => !q.has("eventSlug") || q.get("eventSlug") === e.slug)
      .map((e) => eventOutput(describeEvent(e), req));
  const event = id ? requireValue(events.find((e) => e.id === id)) : undefined;
  if (
    sub &&
    ![
      "booking-fields",
      "calendar-invites",
      "webhooks",
      "private-links",
      "scheduling-config",
      "history",
      "troubleshoot",
    ].includes(sub)
  )
    return unknown();
  if (child && !["booking-fields", "webhooks", "private-links"].includes(sub!)) return unknown();
  const body =
    !sub && (method === "POST" || method === "PATCH")
      ? inputForTeam(team, req.body, event)
      : req.body;
  const result = admin(s, { ...req, parts: ["event-types", ...parts], body });
  if (!sub && method !== "DELETE") return describeEvent(result as EventType);
  return result;
}
function hostAway(s: CalendarState, team: Team, hostId: string, id: string | undefined, req: Call) {
  const { body, method, now } = req;
  const records = s.hostAbsences.filter((a) => a.teamId === team.id && a.hostId === hostId);
  const before = id ? requireValue(records.find((a) => a.id === id)) : undefined;
  if (method === "GET") return before ?? records;
  if (before) checkVersion(req, before.version);
  if (method === "DELETE" && before) {
    s.hostAbsences = s.hostAbsences.filter((a) => a !== before);
    return { id };
  }
  if ((!id && method === "POST") || (before && method === "PATCH")) {
    const value = parse(absenceSchema, {
      ...(before
        ? { start: before.start, end: before.end, reason: before.reason, notes: before.notes }
        : {}),
      ...body,
    });
    if (value.start >= value.end) invalid("The end of the absence must follow the start.");
    if (
      s.hostAbsences.some(
        (a) => a !== before && a.hostId === hostId && a.start < value.end && a.end > value.start,
      )
    )
      conflict("This host already has time off during this period.");
    const row = {
      ...value,
      hostId,
      teamId: team.id,
      id: before?.id ?? crypto.randomUUID(),
      version: (before?.version ?? 0) + 1,
    };
    if (before) Object.assign(before, row);
    else {
      s.hostAbsences.push(row);
      signal(s, "OOO_CREATED", { start: row.start, end: row.end, reason: row.reason }, now);
    }
    return row;
  }
  return unknown();
}
function manageTeam(s: CalendarState, team: Team | undefined, req: Call) {
  const { body, method, now } = req;
  if (method === "GET") return team ?? s.teams;
  if (team) checkVersion(req, team.version);
  if (team && method === "DELETE") {
    if (
      s.events.some((e) => e.teamId === team.id) ||
      s.sequences.some((seq) => seq.teamId === team.id) ||
      s.gatherings.some((e) => e.teamId === team.id && e.state !== "cancelled") ||
      s.savedViews.some((v) => v.teamId === team.id) ||
      s.bookingPools.some((p) => p.teamId === team.id) ||
      s.hostAbsences.some((a) => a.teamId === team.id)
    )
      conflict(
        "Remove this team's links, events, saved views, pools and time off before deleting it.",
      );
    s.teams = s.teams.filter((t) => t !== team);
    return { id: team.id };
  }
  if ((!team && method === "POST") || (team && method === "PATCH")) {
    const { id: _id, version: _version, ...old } = team ?? { id: "", version: 0 };
    const data = parse(teamSchema, {
      timeZone: s.profile.timeZone,
      weekStart: s.profile.weekStart,
      slug: typeof body.name === "string" ? slugify(body.name) : "",
      ...old,
      ...body,
    });
    if (s.profile.username === data.slug || s.teams.some((t) => t !== team && t.slug === data.slug))
      conflict("This public address is already in use.");
    if (data.hostIds.some((id) => !s.hosts.some((h) => h.id === id)))
      invalid("Choose local hosts in this workspace.");
    const row = { ...data, id: team?.id ?? crypto.randomUUID(), version: (team?.version ?? 0) + 1 };
    if (team) {
      const leaving = team.hostIds.filter((id) => !data.hostIds.includes(id));
      if (s.hostAbsences.some((a) => a.teamId === team.id && leaving.includes(a.hostId)))
        conflict("Remove this host's team time off first.");
      if (
        s.gatherings.some(
          (e) =>
            e.teamId === team.id &&
            e.state !== "cancelled" &&
            e.hosts?.some((x) => leaving.includes(x.userId)),
        )
      )
        conflict("Remove this host from team events first.");
      const links = s.events.filter((e) => e.teamId === team.id);
      if (
        links.some((e) =>
          (e.assignAllTeamMembers ? (e.fixedHostIds ?? []) : allHosts(e)).some((id) =>
            leaving.includes(id),
          ),
        )
      )
        conflict("Remove this host from assigned links first.");
      const changed = team.hostIds.join() !== row.hostIds.join();
      Object.assign(team, row);
      if (changed)
        for (const e of links) if (e.assignAllTeamMembers) configure(s, draft(e), now, e);
    } else s.teams.push(row);
    return row;
  }
  return unknown();
}
export function teamRoutes(s: CalendarState, req: Call, admin: Admin): unknown {
  const org = req.parts[0] === "organizations";
  if (org && (req.parts[1] !== "local" || req.parts[2] !== "teams")) return unknown();
  const [id, kind, ...rest] = req.parts.slice(org ? 3 : 1);
  if (org && id === "me" && !kind && req.method === "GET") return s.teams;
  const team = id ? requireValue(s.teams.find((t) => t.id === id)) : undefined;
  if (!kind) return manageTeam(s, team, req);
  if (!team) return unknown();
  if (kind === "events" && !org && !rest.length)
    return eventAdmin(s, { ...req, parts: ["events"] }, team);
  if (kind === "event-type-sequences") return catalog(s, team, rest, req);
  if (kind === "booking-limit-pools") return poolRoutes(s, team, rest, req);
  if (kind === "event-types") return teamEvents(s, team, rest, req, admin);
  if (
    kind === "bookings" &&
    rest.length === 2 &&
    rest[1] === "references" &&
    req.method === "GET"
  ) {
    const b = requireValue(s.bookings.find((b) => b.uid === rest[0] && b.teamId === team.id));
    return admin(s, { ...req, parts: ["bookings", b.uid, "references"] });
  }
  if (kind === "bookings" && !rest.length && req.method === "GET")
    return searchBookings(
      s.bookings.filter((b) => b.teamId === team.id),
      req.q,
      req.now,
    );
  if (kind === "users") {
    const [user, action, item, extra] = rest;
    if (!user || !team.hostIds.includes(user) || extra) return unknown();
    if (action === "ooo") return hostAway(s, team, user, item, req);
    if (action === "schedules" && !item && req.method === "GET") {
      const host = requireValue(s.hosts.find((h) => h.id === user));
      return s.schedules.filter((a) => a.id === host.scheduleId);
    }
  }
  if (kind === "schedules" && !rest.length && req.method === "GET") {
    const id = req.q.get("eventTypeId");
    const links = s.events.filter((e) => e.teamId === team.id && (!id || e.id === id));
    if (id && !links.length) return unknown();
    const roster = id ? allHosts(links[0]!) : team.hostIds;
    const ids = new Set(s.hosts.filter((h) => roster.includes(h.id)).map((h) => h.scheduleId));
    for (const e of links) {
      if (e.scheduleId) ids.add(e.scheduleId);
      for (const rule of e.hostSettings ?? []) if (rule.scheduleId) ids.add(rule.scheduleId);
    }
    return s.schedules.filter((a) => ids.has(a.id));
  }
  return unknown();
}
