import * as v from "valibot";
import { scheduleFor, zoneFor, distinctMeetings, periodCounts, periods } from "./availability";
import {
  dateSchema,
  idSchema,
  int,
  unlimited,
  type Booking,
  type CalendarState,
  type Limits,
} from "./model";
import { allHosts, capNames, intervals, teamFor, effectiveCap, toCounts } from "./teamModel";
import { dayAt, dateIn, monthAt } from "./time";
import { invalid, parse, requireValue } from "./errors";

const scopeSchema = v.strictObject({
  scope: v.picklist(["user", "team", "org"]),
  selectedTeamId: v.optional(idSchema),
  date: v.optional(dateSchema),
  eventTypeId: v.optional(idSchema),
  userUuids: v.optional(v.pipe(v.array(v.union([v.literal("owner"), idSchema])), v.maxLength(100))),
  offset: v.optional(int(0, 1000000), 0),
  limit: v.optional(int(1, 100), 100),
});

type PeriodKey = keyof typeof capNames;
export type Usage = {
  limit: number;
  used: number;
  remaining: number;
  periodStart: string;
  periodEnd: string;
  pending: number;
};
export type Breakdown = Record<PeriodKey, Usage | null>;
function counts(
  rows: Booking[],
  limits: Limits,
  date: string,
  zone: string,
  week: string,
  duration = false,
): Breakdown {
  const activeKeys = Object.values(capNames).filter((key) => limits[key]);
  const result: Breakdown = { perDay: null, perWeek: null, perMonth: null, perYear: null };
  if (!activeKeys.length) return result;
  const start = periods(date, week);
  const n = periodCounts(rows, date, zone, week, activeKeys, duration);
  const pending = periodCounts(
    rows.filter((b) => b.status === "pending"),
    date,
    zone,
    week,
    activeKeys,
    duration,
  );
  const range = {
    day: [date, date],
    week: [start.week, dayAt(start.week, 6)],
    month: [monthAt(date), dayAt(monthAt(date, 1), -1)],
    year: [start.year + "-01-01", start.year + "-12-31"],
  } as const;
  for (const interval of intervals) {
    const key = capNames[interval];
    const limit = limits[key];
    if (!limit) continue;
    const [periodStart, periodEnd] = range[key];
    result[interval] = {
      limit,
      used: n[key],
      pending: pending[key],
      remaining: Math.max(0, limit - n[key]),
      periodStart,
      periodEnd,
    };
  }
  return result;
}

function binding(user: Breakdown, eventType: Breakdown | null) {
  let result: { layer: "eventType" | "user"; limitKey: PeriodKey; remaining: number } | null = null;
  for (const [layer, set] of [
    ["user", user],
    ["eventType", eventType],
  ] as const) {
    for (const key of intervals) {
      const cap = set?.[key];
      if (cap && (!result || cap.remaining < result.remaining))
        result = { layer, limitKey: key, remaining: cap.remaining };
    }
  }
  return result;
}

export function usage(s: CalendarState, raw: unknown, now: number) {
  const { date, scope, selectedTeamId, eventTypeId, userUuids, offset, limit } = parse(
    scopeSchema,
    raw,
  );
  if ((scope === "team") !== !!selectedTeamId) invalid("Choose a team for team scope only.");
  if (scope === "org" && !eventTypeId) invalid("Organization usage requires a link.");
  const event = eventTypeId ? requireValue(s.events.find((e) => e.id === eventTypeId)) : undefined;
  const team = selectedTeamId
    ? requireValue(s.teams.find((t) => t.id === selectedTeamId))
    : event
      ? teamFor(s, event)
      : undefined;
  if (
    event &&
    ((scope === "team" && event.teamId !== selectedTeamId) ||
      (scope === "user" && event.mode !== "personal"))
  )
    invalid("The link does not belong to this scope.");
  const hostIds = event
    ? event.mode === "personal"
      ? ["owner"]
      : allHosts(event)
    : (team?.hostIds ?? ["owner"]);
  if (userUuids?.some((id) => !hostIds.includes(id)))
    invalid("Choose hosts in the selected scope.");
  const selected = hostIds.filter((id) => !userUuids || userUuids.includes(id));
  // Use an accepted representative when one or more seats have cleared
  // review. A session is pending only while every remaining seat is pending.
  const meetings = distinctMeetings([
    ...s.bookings.filter((b) => b.status === "pending"),
    ...s.bookings.filter((b) => b.status === "accepted"),
  ]);
  const day = (zone: string) => date ?? dateIn(now, zone);
  const eventType = event
    ? (() => {
        const timeZone = zoneFor(s, event);
        const week = event.weekStart ?? team?.weekStart ?? s.profile.weekStart;
        const rows = meetings.filter((b) => b.eventTypeId === event.id);
        return {
          eventTypeId: event.id,
          title: event.title,
          timeZone,
          ...counts(rows, event.bookingLimitsCount, day(timeZone), timeZone, week),
          duration: counts(rows, event.bookingLimitsDuration, day(timeZone), timeZone, week, true),
        };
      })()
    : null;
  const teamUsage = team
    ? {
        id: team.id,
        name: team.name,
        timeZone: team.timeZone,
        ...counts(
          meetings.filter((b) => b.teamId === team.id),
          team.bookingLimits,
          day(team.timeZone),
          team.timeZone,
          team.weekStart,
        ),
      }
    : null;
  const pool =
    team && event
      ? s.bookingPools.find((p) => p.teamId === team.id && p.eventTypeIds.includes(event.id))
      : undefined;
  const users = selected.slice(offset, offset + limit).map((userUuid) => {
    const person =
      userUuid === "owner" ? undefined : requireValue(s.hosts.find((h) => h.id === userUuid));
    const timeZone = person ? scheduleFor(s, person.scheduleId).timeZone : s.profile.timeZone;
    const rows = meetings.filter((b) => b.hostIds.includes(userUuid));
    const caps = person ? (person.bookingLimitsCount ?? unlimited()) : s.profile.bookingLimitsCount;
    const user = counts(rows, caps, day(timeZone), timeZone, s.profile.weekStart);
    const poolUsage =
      pool && team && event && !event.fixedHostIds?.includes(userUuid)
        ? {
            id: pool.id,
            name: pool.name,
            timeZone: team.timeZone,
            mode: pool.mode,
            ...counts(
              rows.filter(
                (b) =>
                  b.hostIds[0] === userUuid &&
                  (pool.mode === "SHARED"
                    ? pool.eventTypeIds.includes(b.eventTypeId)
                    : b.eventTypeId === event.id),
              ),
              toCounts(effectiveCap(pool, userUuid, caps)),
              day(team.timeZone),
              team.timeZone,
              team.weekStart,
            ),
          }
        : null;
    return {
      userUuid,
      name: person?.name ?? s.profile.name,
      timeZone,
      user,
      binding: binding(user, eventType),
      pool: poolUsage,
    };
  });
  return { date: date ?? null, eventType, users, total: selected.length, team: teamUsage };
}
export type UsageReport = ReturnType<typeof usage>;
