import { bounds, candidates, exposeSlot, zoneFor } from "./availability";
import { dateIn, dayAt } from "./time";
import { eventBy, eventForMove } from "./events";
import { bookingRoute, eligibleForRoute, routedEntry } from "./routedHost";
import { fail, invalid, parse, requireValue } from "./errors";
import {
  dateSchema,
  movable,
  linkOwner,
  moveLocked,
  instant,
  zoneSchema,
  type CalendarState,
  type EventType,
  type Booking,
} from "./model";
import type { HostOverride } from "./restrictions";
import { checkVersion, single, type Call } from "./request";
export function overrideQuery(hostId: string, q: URLSearchParams): HostOverride {
  function flag(key: string) {
    const value = q.get(key);
    if (value !== null && value !== "true" && value !== "false")
      invalid("Use true or false for " + key + ".");
    return value === "true";
  }
  return {
    hostId,
    allowConflicts: flag("allowConflicts"),
    allowBookingOutOfBounds: flag("allowBookingOutOfBounds"),
    skipBookingLimits: flag("skipBookingLimits"),
  };
}
type SlotAccess = { owner: boolean; hostId?: string; force?: boolean };
export function slots(s: CalendarState, req: Call, { owner, hostId, force }: SlotAccess) {
  const { now, q, headers } = req;
  const managing = headers.get("x-anveio-booking");
  const uid = single(q, "bookingUidToReschedule");
  // Knowing a booking UID is not proof of access. A receipt always
  // uses guest rules, even when the host is previewing a guest link.
  if (uid !== undefined && managing === null && !owner)
    fail(401, "unauthorized", "Use your private booking link or organizer access.");
  const asHost = owner && managing === null;
  const existing =
    managing !== null
      ? requireValue(
          s.bookings.find((b) => b.receiptId === managing && (uid === undefined || b.uid === uid)),
        )
      : uid !== undefined
        ? requireValue(s.bookings.find((b) => b.uid === uid))
        : undefined;
  if (existing) checkVersion(req, existing.version);
  const { e } = eventBy(
    s,
    existing ? { eventTypeId: existing.eventTypeId } : Object.fromEntries(q),
    now,
    !!existing,
  );
  if (existing) {
    const expected: Record<string, string | null> = {
      eventTypeId: e.id,
      eventTypeSlug: e.slug,
      username: linkOwner(e, s),
      privateLinkId: existing.privateLinkId,
    };
    for (const [key, value] of Object.entries(expected))
      if (q.has(key) && single(q, key) !== value)
        invalid("The requested link does not match this booking.");
  }
  if (existing && !movable(existing, now, e)) fail(410, "closed", "This booking cannot be moved.");
  if (existing && !asHost && moveLocked(existing, e, now))
    fail(403, "disabled", "This booking cannot be moved.");
  const reference = headers.get("x-anveio-routing");
  const route = existing
    ? bookingRoute(s, existing.uid)
    : routedEntry(s, e, reference ?? undefined, now);
  const selected =
    hostId ??
    (existing && e.mode === "roundRobin" && q.get("rescheduleWithSameHost") === "true"
      ? existing.hostIds[0]
      : undefined);
  return slotsFor(
    s,
    eligibleForRoute(existing ? eventForMove(e, existing, asHost) : e, route, selected),
    req,
    existing,
    force && hostId ? overrideQuery(hostId, q) : undefined,
    !!hostId,
  );
}

export function slotsFor(
  s: CalendarState,
  e: EventType,
  { now, q }: Call,
  existing?: Booking,
  override?: HostOverride,
  withTime = false,
) {
  const zone = zoneFor(s, e);
  const tz = parse(zoneSchema, q.get("timeZone") ?? "UTC");
  const length = Number(q.get("duration") ?? existing?.lengthInMinutes ?? e.lengthInMinutes);
  const { firstDay, lastDay } = bounds(s, e, now);
  const begin = q.get("start") ?? (e.options ? dateIn(e.options[0]!, zone) : firstDay);
  const end = q.get("end") ?? (e.options ? dateIn(e.options.at(-1)!, zone) : lastDay);
  const date = (t: string) =>
    t.length === 10 ? parse(dateSchema, t) : dateIn(parse(instant, t), zone);
  const from = date(begin),
    to = date(end);
  const emptyWindow = to < from && !e.options && !q.has("start") && !q.has("end");
  if ((!emptyWindow && to < from) || (!e.options && dayAt(from, 366) < to))
    invalid("Request a valid time window of at most one year.");
  const grouped: Record<string, object[]> = {};
  const wanted = q.get("format");
  if (wanted && !["time", "range", "days"].includes(wanted))
    invalid("Choose days, time or range format.");
  const focus = q.get("displayFrom");
  const count = Number(q.get("displayDays") ?? 1);
  if ((q.has("displayDays") && !focus) || !Number.isInteger(count) || count < 1 || count > 7)
    invalid("Display one to seven days from a selected date.");
  const localFrom = focus !== null ? parse(dateSchema, focus) : "";
  const localTo = localFrom ? dayAt(localFrom, count - 1) : "9999-12-31";
  if (emptyWindow) return wanted === "days" ? [] : {};
  // Host and visitor dates can differ by two across the date line.
  const left = localFrom && dayAt(localFrom, -2) > from ? dayAt(localFrom, -2) : from;
  const right = localFrom && dayAt(localTo, 2) < to ? dayAt(localTo, 2) : to;
  const entries = candidates(s, e, now, left, right, length, {
    booking: existing?.uid,
    override,
    display: {
      zone: tz,
      daily: wanted === "days",
      from: localFrom,
      to: localTo,
      start: begin.length > 10 ? Date.parse(begin) : -Infinity,
      end: end.length > 10 ? Date.parse(end) : Infinity,
      omit: wanted === "days" || !!focus ? existing?.start : undefined,
    },
  });
  if (wanted === "days") return entries.map((row) => dateIn(row.start, tz));
  for (const row of entries) {
    const day = dateIn(row.start, tz);
    (grouped[day] ??= []).push(
      override
        ? {
            time: row.start,
            start: row.start,
            end: row.end,
            overrideReasons: row.overrideReasons,
            overrideCalendarProviders: [],
            bypassed: !!row.overrideReasons?.length,
          }
        : {
            ...(wanted === "range" ? exposeSlot(row) : { start: row.start }),
            ...(withTime ? { time: row.start } : {}),
          },
    );
  }
  return grouped;
}

export function hostOptions(s: CalendarState, id: string, q: URLSearchParams) {
  const e = requireValue(s.events.find((x) => x.id === id));
  const hosts =
    e.mode === "personal"
      ? [{ id: "owner", name: s.profile.name, username: s.profile.username, avatarUrl: null }]
      : e.hostIds.map((id) => {
          const host = requireValue(s.hosts.find((h) => h.id === id));
          return { id: host.id, name: host.name, username: null, avatarUrl: null };
        });
  const term = single(q, "search")?.trim().toLowerCase();
  if (term && term.length > 100) invalid("Shorten the host search to 100 characters.");
  const cursor = single(q, "afterUserId");
  const hits = term
    ? hosts.filter(
        (h) => h.name.toLowerCase().includes(term) || h.username?.toLowerCase().includes(term),
      )
    : hosts;
  const pos = cursor !== undefined ? hits.findIndex((h) => h.id === cursor) + 1 : 0;
  if (cursor !== undefined && !pos) invalid("Use a host from the current search.");
  const page = hits.slice(pos, pos + 50);
  return {
    canChooseHost: e.mode === "roundRobin",
    hosts: page,
    nextCursor: pos + page.length < hits.length ? page.at(-1)!.id : null,
    defaultHostUserId: hosts.length === 1 ? hosts[0]!.id : null,
  };
}
