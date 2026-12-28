import * as v from "valibot";
import { invalid, conflict, requireValue, parse } from "./errors";
import type { CalendarState, Host, EventType } from "./model";
import {
  capNames,
  intervals,
  capSchema,
  poolSchema,
  effectiveCap,
  type Allowance,
  type Pool,
  type Team,
} from "./teamModel";
import { type Call, checkVersion, unknown } from "./request";

export function poolHosts(s: CalendarState, pool: Pool) {
  const ids = new Set(
    s.events.filter((e) => pool.eventTypeIds.includes(e.id)).flatMap((e) => e.hostIds),
  );
  return s.hosts.filter((h) => ids.has(h.id)).sort((a, b) => a.id.localeCompare(b.id));
}
function describe(pool: Pool, host: Host) {
  return {
    userId: host.id,
    name: host.name,
    hostLimit: pool.hostLimits[host.id] ?? {},
    effectiveLimit: effectiveCap(pool, host.id, host.bookingLimitsCount),
  };
}
const summary = (e: EventType) => ({ id: e.id, title: e.title, slug: e.slug, hostIds: e.hostIds });
function hostCap(input: Allowance, pool: Pool, host: Host) {
  const clean: Allowance = {};
  for (const key of intervals) {
    const value = input[key];
    if (!value) continue;
    if (!pool[key]) invalid("Set a pool limit for this interval first.");
    const upper = host.bookingLimitsCount?.[capNames[key]];
    if (upper && value > upper) invalid("The limit exceeds this host’s overall allowance.");
    clean[key] = value;
  }
  return clean;
}
export function poolRoutes(s: CalendarState, team: Team, parts: string[], req: Call) {
  const { method, body } = req;
  const [id, nested, userId, extra] = parts;
  if (extra) return unknown();
  const pools = s.bookingPools.filter((p) => p.teamId === team.id);
  const eligible = s.events.filter(
    (e) => e.teamId === team.id && e.mode === "roundRobin" && !e.options,
  );
  if (!id && method === "GET") return { pools, eventTypes: eligible.map(summary) };
  const pool = id ? requireValue(pools.find((p) => p.id === id)) : undefined;
  if (pool) checkVersion(req, pool.version);
  if (pool && nested === "hosts") {
    const hosts = poolHosts(s, pool);
    if (!userId && method === "GET") return hosts.map((h) => describe(pool, h));
    if (!userId) return unknown();
    const host = requireValue(hosts.find((h) => h.id === userId));
    if (method === "DELETE") delete pool.hostLimits[userId];
    else if (method === "PUT" || method === "PATCH") {
      const { hostLimit } = parse(v.strictObject({ hostLimit: capSchema }), body);
      const next = hostCap(
        { ...(method === "PATCH" && pool.hostLimits[userId]), ...hostLimit },
        pool,
        host,
      );
      if (Object.keys(next).length) pool.hostLimits[userId] = next;
      else delete pool.hostLimits[userId];
    } else return unknown();
    pool.version++;
    return { ...describe(pool, host), version: pool.version };
  }
  if (nested) return unknown();
  if (pool && method === "DELETE") {
    s.bookingPools = s.bookingPools.filter((p) => p !== pool);
    return { id };
  }
  if (pool && method === "GET") return pool;
  if ((!id && method === "POST") || (pool && method === "PATCH")) {
    const {
      id: _id,
      teamId: _teamId,
      version: _version,
      hostLimits: _caps,
      ...defaults
    } = pool ?? { id: "", teamId: "", version: 0, hostLimits: {} };
    const data = parse(poolSchema, { ...defaults, ...body });
    if (!intervals.some((key) => data[key])) invalid("Set a limit for at least one interval.");
    const ids = new Set(data.eventTypeIds);
    if (data.eventTypeIds.some((key) => !eligible.some((e) => e.id === key)))
      invalid("Choose round-robin links belonging to this team.");
    if (pools.some((p) => p !== pool && p.eventTypeIds.some((k) => ids.has(k))))
      conflict("Each link can belong to only one pool.");
    const next: Pool = {
      ...data,
      id: pool?.id ?? crypto.randomUUID(),
      version: (pool?.version ?? 0) + 1,
      teamId: team.id,
      hostLimits: pool?.hostLimits ?? {},
    };
    // Changes to the link list and mode preserve personal limits. A deleted
    // interval restores inheritance, including for temporarily absent hosts.
    for (const caps of Object.values(next.hostLimits))
      for (const key of intervals) if (!data[key]) delete caps[key];
    if (pool) Object.assign(pool, next);
    else s.bookingPools.push(next);
    return next;
  }
  return unknown();
}
