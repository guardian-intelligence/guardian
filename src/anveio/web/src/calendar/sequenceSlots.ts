import { candidates, diagnose, type PlannedTime, zoneFor } from "./availability";
import {
  dateSchema,
  instant,
  zoneSchema,
  type CalendarState,
  type EventType,
  type Slot,
} from "./model";
import { dateIn, dayAt, iso, MINUTE } from "./time";
import { CalendarError, invalid, parse } from "./errors";

export function atSegment<T>(position: number, fn: () => T) {
  try {
    return fn();
  } catch (error) {
    if (error instanceof CalendarError) error.details = { position };
    throw error;
  }
}

// Explore hosts in scheduler order. A locally preferred rotating host can
// block a mandatory host later through a buffer or a cumulative limit.
export function planSequence(
  s: CalendarState,
  links: EventType[],
  now: number,
  start: string,
  effort = { remaining: 10000 },
) {
  const prior: PlannedTime[] = [];
  let furthest = 0;
  function visit(position: number, time: string): boolean {
    if (position === links.length) return true;
    if (--effort.remaining < 0)
      invalid("Narrow the date range or reduce the number of rotating hosts.");
    const e = links[position]!;
    furthest = Math.max(position, furthest);
    const choice = diagnose(s, e, now, time, e.lengthInMinutes, { prior });
    if (!choice.available) return false;
    const options =
      e.mode === "collective"
        ? [choice.selected]
        : choice.hosts
            .filter((h) => h.available && e.hostIds.includes(h.id))
            .map((h) => [h.id, ...(e.fixedHostIds ?? [])]);
    for (const hostIds of options) {
      prior.push({
        uid: "proposed-" + position,
        teamId: e.teamId ?? undefined,
        hostIds,
        eventTypeId: e.id,
        start: time,
        end: choice.end,
        lengthInMinutes: e.lengthInMinutes,
        before: e.beforeEventBuffer,
        after: e.afterEventBuffer,
      });
      if (visit(position + 1, choice.end)) return true;
      prior.pop();
    }
    return false;
  }
  return { path: visit(0, start) ? prior : undefined, position: furthest };
}

function boundary(value: string | null, end = false) {
  if (!value) invalid("Specify start and end in UTC.");
  return Date.parse(
    value.length === 10
      ? parse(dateSchema, value) + (end ? "T23:59:59.999Z" : "T00:00:00Z")
      : parse(instant, value),
  );
}
export function sequenceSlots(
  s: CalendarState,
  links: EventType[],
  q: URLSearchParams,
  now: number,
) {
  const start = boundary(q.get("start")),
    end = boundary(q.get("end"), true);
  if (end < start || end - start > 368 * 86400000)
    invalid("Choose at most a year plus two time-zone boundary days.");
  const format = q.get("format") ?? "time";
  if (!["time", "days", "range"].includes(format)) invalid("Choose time, days or range.");
  const zone = parse(zoneSchema, q.get("timeZone") ?? "UTC");
  const count = Number(q.get("displayDays") ?? 1);
  const focus = q.has("displayFrom") ? parse(dateSchema, q.get("displayFrom")) : "";
  if (!Number.isInteger(count) || count < 1 || count > 7 || (!focus && q.has("displayDays")))
    invalid("Display one to seven days from a specified date.");
  const last = focus ? dayAt(focus, count - 1) : "9999-12-31";
  const first = links[0]!;
  const tz = zoneFor(s, first);
  const left = dateIn(start, tz),
    right = dateIn(end, tz);
  const from = focus && dayAt(focus, -2) > left ? dayAt(focus, -2) : left;
  const to = focus && dayAt(last, 2) < right ? dayAt(last, 2) : right;
  const effort = { remaining: 75000 };
  const rows = candidates(s, first, now, from, to, first.lengthInMinutes, {
    display: { zone, daily: format === "days", from: focus, to: last, start, end },
    accept: (row) => !!planSequence(s, links, now, row.start, effort).path,
  });
  if (format === "days") return rows.map((x) => dateIn(x.start, zone));
  const grouped: Record<string, (Slot | { start: string })[]> = {};
  const total = links.reduce((sum, e) => sum + e.lengthInMinutes, 0);
  for (const item of rows) {
    const group = dateIn(item.start, zone);
    (grouped[group] ??= []).push(
      format === "range"
        ? { start: item.start, end: iso(Date.parse(item.start) + total * MINUTE) }
        : { start: item.start },
    );
  }
  return grouped;
}
