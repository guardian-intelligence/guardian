import { type Booking, type CalendarState, type Away, active, tagKey, heldWindows } from "./model";
import { dateIn, iso } from "./time";
import { conflictsFor } from "./calendarModel";
import { countQuery, single, paginate, queryArray } from "./request";
import { invalid } from "./errors";

function direction(q: URLSearchParams, key: string) {
  const value = single(q, key);
  if (value === undefined) return 0;
  if (value === "asc") return 1;
  if (value === "desc") return -1;
  return invalid("Choose asc or desc for " + key + ".");
}

export function listAbsences(rows: Away[], q: URLSearchParams) {
  const start = direction(q, "sortStart"),
    end = direction(q, "sortEnd");
  const take = countQuery(q, "take", 250, 1, 250);
  const skip = countQuery(q, "skip", 0, 0);
  // Don't reorder the store when a reader asks for a different sort.
  const sorted =
    start || end
      ? [...rows].sort(
          (a, b) => start * a.start.localeCompare(b.start) || end * a.end.localeCompare(b.end),
        )
      : rows;
  return sorted.slice(skip, skip + take);
}

function matchesTag(q: URLSearchParams) {
  const raw = single(q, "tag");
  if (raw === undefined) return () => true;
  const tag = tagKey(raw.trim());
  if (!tag || raw.trim().length > 40) invalid("Choose one tag.");
  return (names: string[] | undefined) => names?.some((t) => tagKey(t) === tag);
}
export function listEvents(
  s: CalendarState,
  q: URLSearchParams,
  oneOff: boolean,
  requireUser: boolean,
) {
  if (["orgId", "orgSlug", "usernames"].some((k) => q.has(k)))
    invalid("Use a single personal username to list booking links.");
  const username = single(q, "username");
  const slug = single(q, "eventSlug");
  if (username === "" || slug === "" || (requireUser && slug && !username))
    invalid("Provide a username with the event slug.");
  const created = direction(q, "sortCreatedAt");
  const tagged = matchesTag(q);
  const selected = s.events.filter(
    (e) =>
      !!e.options === oneOff &&
      tagged(e.tags) &&
      (!username || (!e.teamId && username === s.profile.username)) &&
      (!slug || e.slug === slug),
  );
  if (created) selected.sort((a, b) => created * a.createdAt.localeCompare(b.createdAt));
  return selected;
}

export function searchBookings(rows: Booking[], q: URLSearchParams, now: number) {
  const tagged = matchesTag(q);
  const statuses = q.getAll("status").flatMap((s) => s.split(","));
  const ids = [
    ...q.getAll("eventTypeId"),
    ...q.getAll("eventTypeIds").flatMap((s) => s.split(",")),
  ];
  const teams = ["teamId", "teamsIds", "teamIds"].flatMap((key) => queryArray(q, key));
  const email = q.get("attendeeEmail")?.toLowerCase();
  const name = q.get("attendeeName")?.toLowerCase();
  const uid = q.get("bookingUid");
  const at = iso(now);
  const dates = [
    "afterStart",
    "beforeEnd",
    "afterCreatedAt",
    "beforeCreatedAt",
    "afterUpdatedAt",
    "beforeUpdatedAt",
  ]
    .filter((k) => q.has(k))
    .map((k) => {
      const time = Date.parse(q.get(k)!);
      if (!Number.isFinite(time)) invalid("Choose a valid date filter.");
      return {
        field: k.includes("Created")
          ? ("createdAt" as const)
          : k.includes("Updated")
            ? ("updatedAt" as const)
            : k.endsWith("End")
              ? ("end" as const)
              : ("start" as const),
        lower: k.startsWith("after"),
        time: iso(time),
      };
    });
  const result = rows.filter(
    (b) =>
      tagged(b.tags) &&
      (!uid || uid === b.uid) &&
      (!teams.length || (!!b.teamId && teams.includes(b.teamId))) &&
      (!ids.length || ids.includes(b.eventTypeId)) &&
      (!email || email === b.attendee.email) &&
      (!name || b.attendee.name.toLowerCase().includes(name)) &&
      dates.every((d) => (d.lower ? b[d.field] >= d.time : b[d.field] <= d.time)) &&
      (!statuses.length ||
        statuses.some(
          (k) =>
            b.status === k ||
            (k === "upcoming" && active(b) && b.end > at) ||
            (k === "past" && active(b) && b.end <= at) ||
            (k === "unconfirmed" && b.status === "pending") ||
            (k === "recurring" && b.seriesId),
        )),
  );
  const sortKeys = [
    ["sortStart", "start"],
    ["sortEnd", "end"],
    ["sortCreated", "createdAt"],
    ["sortUpdatedAt", "updatedAt"],
  ] as const;
  const sorts = sortKeys.filter(([key]) => q.has(key));
  if (sorts.some(([key]) => !["asc", "desc"].includes(q.get(key)!))) invalid("Choose asc or desc.");
  result.sort((a, b) => {
    for (const [key, field] of sorts) {
      const order = a[field].localeCompare(b[field]);
      if (order) return q.get(key) === "desc" ? -order : order;
    }
    if (!sorts.length && statuses.length) {
      const order = a.start.localeCompare(b.start);
      if (order) return statuses[0] === "past" ? -order : order;
    }
    return b.uid.localeCompare(a.uid);
  });
  return paginate(result, q, (b) => b.uid);
}
export function insights(bookings: Booking[], zone: string) {
  const trends = new Map<string, number>(),
    members = new Map<string, number>(),
    titles = new Map<string, number>();
  let minutes = 0,
    accepted = 0,
    pending = 0,
    absent = 0,
    cancelled = 0,
    rejected = 0;
  for (const b of bookings) {
    if (b.status === "pending") pending++;
    if (b.status === "cancelled") cancelled++;
    if (b.status === "rejected") rejected++;
    if (b.status !== "accepted") continue;
    accepted++;
    if (b.absent) absent++;
    minutes += b.lengthInMinutes;
    const day = dateIn(b.start, zone);
    trends.set(day, (trends.get(day) ?? 0) + 1);
    for (const name of b.hostNames) members.set(name, (members.get(name) ?? 0) + 1);
    titles.set(b.title, (titles.get(b.title) ?? 0) + 1);
  }
  return {
    total: bookings.length,
    accepted,
    pending,
    cancelled,
    rejected,
    absent,
    minutes,
    averageDuration: accepted ? Math.round(minutes / accepted) : 0,
    trends: [...trends.entries()].sort(([a], [b]) => a.localeCompare(b)),
    members: [...members.entries()],
    titles: [...titles.entries()].sort((a, b) => b[1] - a[1]),
  };
}
export function dashboard({
  profile,
  bookings,
  events,
  schedules,
  teams,
  bookingPools,
  hostAbsences,
  hosts,
  busy,
  away,
  links,
  services,
  gatherings,
  inviteRules,
  savedViews,
  viewDefaults,
  calendarSources,
  calendarEntries,
  reservations,
}: CalendarState) {
  const occupied = [
    ...conflictsFor({ calendarEntries, calendarSources }, schedules.find((x) => x.isDefault)!.id),
    ...gatherings
      .filter((e) => e.state === "published")
      .flatMap((e) =>
        e.sessions
          .filter((x) => !x.cancelledAt)
          .map((x) => ({ start: x.startTime, end: x.endTime })),
      ),
    ...heldWindows(reservations)
      .filter((r) => r.hostIds.includes("owner"))
      .map((r) => ({
        start: iso(Date.parse(r.start) - r.before * 60000),
        end: iso(Date.parse(r.end) + r.after * 60000),
        expiresAt: r.expiresAt,
      })),
  ];
  return {
    profile,
    bookings,
    events,
    schedules,
    teams,
    bookingPools,
    hostAbsences,
    hosts,
    busy,
    away,
    links,
    services,
    occupied,
    inviteRules,
    savedViews,
    viewDefaults,
  };
}
