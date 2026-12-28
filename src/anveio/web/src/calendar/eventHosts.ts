import * as v from "valibot";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import type { Gathering } from "./eventModel";
import type { Team } from "./teamModel";
import { type CalendarState, email, idSchema, line } from "./model";
import { paginate, unknown, type Call } from "./request";
import { iso } from "./time";

export function roster(s: CalendarState, e: Gathering) {
  const selected = (e.hosts ?? []).filter((x) => x.userId !== "owner");
  const team = s.teams.find((t) => t.id === e.teamId);
  if (selected.some((x) => !team?.hostIds.includes(x.userId)))
    invalid("Choose hosts from the event’s team.");
  e.hosts = [{ userId: "owner" }, ...selected];
  return new Set(e.hosts.map((x) => x.userId));
}
export function candidates(s: CalendarState, e: Gathering, req: Call) {
  if (req.method !== "GET" || req.parts.length !== 3) return unknown();
  const team = s.teams.find((t) => t.id === e.teamId);
  if (!team) invalid("Host selection is available for team events.");
  const query = parse(line(255, 0), req.q.get("search") ?? "").toLowerCase();
  const hosts = s.hosts
    .filter((h) => team.hostIds.includes(h.id) && h.name.toLowerCase().includes(query))
    .map((h) => ({ userId: h.id, name: h.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
  return paginate(hosts, req.q, (x) => x.userId);
}

export function listEvents(s: CalendarState, req: Call, team?: Team) {
  const { q, now } = req,
    status = q.get("status"),
    at = iso(now);
  const search = q.get("search")?.toLowerCase();
  if (status !== null && !["upcoming", "past", "draft", "published", "cancelled"].includes(status))
    invalid("Choose an event status.");
  const items = s.gatherings.filter((e) => {
    if (team && e.teamId !== team.id) return false;
    if (q.has("slug") && q.get("slug") !== e.slug) return false;
    if (search && !e.title.toLowerCase().includes(search)) return false;
    if (status === null || e.state === status) return true;
    if (e.state === "draft" || (status !== "past" && status !== "upcoming")) return false;
    const upcoming =
      e.state === "published"
        ? e.sessions.some((x) => !x.cancelledAt && x.endTime > at)
        : e.sessions[0]!.startTime > at;
    return (status === "upcoming") === upcoming;
  });
  const ascending = status === "draft" || status === "upcoming";
  items.sort(
    (a, b) =>
      (ascending ? 1 : -1) * a.sessions[0]!.startTime.localeCompare(b.sessions[0]!.startTime) ||
      a.id.localeCompare(b.id),
  );
  // The local dashboard requests the complete workspace. Use the versioned API or a page parameter for pagination.
  if (!team && !q.has("limit") && !q.has("cursor") && !req.headers.has("cal-api-version"))
    return items;
  const page = new URLSearchParams(q);
  if (
    page.has("cursor") &&
    !items.some((x) => (status ?? "all") + "." + x.id === page.get("cursor"))
  )
    fail(400, "invalid_cursor", "This page does not match the current filter.");
  return paginate(items, page, (x) => (status ?? "all") + "." + x.id);
}

const address = v.strictObject({ email });
const order = v.strictObject({ coHostIds: v.pipe(v.array(idSchema), v.maxLength(500)) });
export function coHostDrafts(e: Gathering, req: Call, record: (action: string) => void) {
  const { parts, method, now, body } = req;
  if (parts.length > 4) return unknown();
  const id = parts[3],
    rows = e.coHosts ?? [];
  if (!id && method === "GET") return rows;
  if (e.state === "cancelled") conflict("This event is cancelled.");
  if (!id && method === "POST") {
    const { email } = parse(address, body);
    const prev = rows.find((x) => x.email === email);
    if (!prev && rows.length >= 500) invalid("An event can have up to 500 co-host drafts.");
    const row = prev ?? {
      id: crypto.randomUUID(),
      email,
      status: "DRAFT" as const,
      updatedAt: iso(now),
    };
    row.updatedAt = iso(now);
    if (!prev) rows.push(row);
    e.coHosts = rows;
    record(prev ? "co_host_draft_updated" : "co_host_draft_added");
    return row;
  }
  if (id === "order" && method === "PATCH") {
    const { coHostIds } = parse(order, body);
    const byId = new Map(rows.map((x) => [x.id, x]));
    if (
      coHostIds.length !== rows.length ||
      new Set(coHostIds).size !== rows.length ||
      coHostIds.some((x) => !byId.has(x))
    )
      fail(400, "invalid_order", "Order every current co-host draft exactly once.");
    e.coHosts = coHostIds.map((x) => byId.get(x)!);
    record("co_host_drafts_reordered");
    return e.coHosts;
  }
  if (id && method === "DELETE") {
    const row = requireValue(rows.find((x) => x.id === id));
    e.coHosts = rows.filter((x) => x !== row);
    record("co_host_draft_removed");
    return { id };
  }
  return unknown();
}
