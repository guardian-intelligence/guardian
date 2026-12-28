import ICAL from "ical.js";
import { coalesce, type Snapshot, type Interval } from "./calendarModel";
import { CalendarError, invalid } from "./errors";
import {
  dateIn,
  dayAt,
  dayBoundary,
  dayIndex,
  instants,
  iso,
  monthAt,
  validZone,
  wall,
  MINUTE,
} from "./time";

// Parse into jCal in memory. Only date ranges and summary counts cross the
// import boundary. Never fetch feed URLs, dereference attachments or issue
// alarm actions. Reject unsupported recurrence rules instead of omitting busy time.
type Property = [string, Record<string, string>, string, ...unknown[]];
type Component = [string, Property[], Component[]];
type CalendarTime = {
  day: string;
  clock: string;
  second: number;
  zone: string;
  allDay: boolean;
  ms: number;
};
type Rule = Record<string, unknown>;
const DAY = 86400000;
const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const one = (rows: Property[], name: string) => rows.find((p) => p[0] === name);
function scalar(value: unknown) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return invalid("Unsupported calendar property.");
}
const field = (rows: Property[], name: string) => scalar(one(rows, name)?.[3] ?? "");
// RFC 5545 sections 3.3.5 and 3.3.10 distinguish literal date-times
// from generated repeats. Literals use the earlier offset, even inside
// a gap. A recurrence rule skips a missing local clock time entirely.
function explicitTime(day: string, clock: string, zone: string) {
  const instant = instants(day, clock, zone)[0];
  if (instant !== undefined) return instant;
  const prior = instants(dayAt(day, -1), clock, zone)[0];
  if (prior === undefined) invalid("Cannot resolve a time zone change in this calendar.");
  return prior + DAY;
}
function readTime(value: unknown, zone: string): CalendarTime {
  const match =
    /^((?:19|20)\d\d-\d\d-\d\d)(?:T([01]\d:[0-5]\d|2[0-3]:[0-5]\d):([0-5]\d)(Z)?)?$/.exec(
      String(value),
    );
  if (!match || !Number.isFinite(Date.parse(match[1]!)) || dayAt(match[1]!) !== match[1])
    invalid("Check calendar dates and times.");
  const day = match[1]!,
    clock = match[2] ?? "00:00",
    second = Number(match[3] ?? 0);
  if (match[4]) zone = "UTC";
  if (!validZone(zone))
    invalid("A calendar time zone is not supported. Export in UTC or an IANA time zone.");
  const t = !match[2] ? dayBoundary(day, zone) : explicitTime(day, clock, zone);
  return { day, clock, second, zone, allDay: !match[2], ms: t + second * 1000 };
}
function time(p: Property, fallback: string) {
  return readTime(p[3], p[1].tzid ?? fallback);
}
type Span = { days: number; milliseconds: number };
function duration(value: unknown, allDay = false): Span {
  const str = String(value).replace(/^\+/, "");
  if (!/^P(?:\d+W|\d+D|(?:\d+D)?T(?:\d+H(?:\d+M(?:\d+S)?)?|\d+M(?:\d+S)?|\d+S))$/.test(str))
    invalid("Unsupported calendar duration.");
  if (allDay && str.includes("T")) invalid("Use whole days or weeks for an all-day event.");
  const valueParts = ICAL.Duration.fromString(str);
  const sec = valueParts.toSeconds();
  if (!Number.isSafeInteger(sec) || sec <= 0 || sec > (DAY * 366) / 1000)
    invalid("Use event durations of at most one year.");
  const days = valueParts.weeks * 7 + valueParts.days;
  return { days, milliseconds: sec * 1000 - days * DAY };
}
// DURATION counts weeks and days on the local calendar before adding the
// elapsed clock component. A timed DTEND fixes an elapsed duration for the
// entire series. All-day dates use exclusive civil-day boundaries.
function finish(ms: number, zone: string, span: Span, allDay?: string) {
  if (!span.days) return ms + span.milliseconds;
  if (allDay) return dayBoundary(dayAt(allDay, span.days), zone);
  const local = wall(ms, zone);
  const next = explicitTime(dayAt(local.date, span.days), local.time, zone);
  return next + (((ms % MINUTE) + MINUTE) % MINUTE) + span.milliseconds;
}
function readPeriod(value: unknown, zone: string) {
  if (!Array.isArray(value) || value.length !== 2) invalid("Check the calendar period.");
  const start = readTime(value[0], zone);
  if (start.allDay) invalid("A calendar period needs a start time.");
  const relative = /^\+?P/.test(String(value[1]));
  const closing = relative ? undefined : readTime(value[1], start.zone);
  if (closing?.allDay) invalid("A calendar period needs an end time.");
  const end = closing ? closing.ms : finish(start.ms, start.zone, duration(value[1]));
  if (end <= start.ms) invalid("A calendar period must end after its start.");
  return { start: start.ms, end };
}
const asList = (value: unknown) =>
  Array.isArray(value) ? value.map(scalar) : value === undefined ? [] : [scalar(value)];
function recurrence(rule: Rule, start: CalendarTime, check: () => void) {
  const freq = String(rule.freq),
    interval = Number(rule.interval ?? 1),
    count = Number(rule.count ?? 100000000);
  if (
    Object.keys(rule).some(
      (k) =>
        ![
          "freq",
          "interval",
          "until",
          "count",
          "byday",
          "bymonth",
          "bymonthday",
          "wkst",
          "bysetpos",
        ].includes(k),
    ) ||
    !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq) ||
    !Number.isInteger(interval) ||
    interval < 1 ||
    !Number.isInteger(count) ||
    count < 1 ||
    ("until" in rule && "count" in rule)
  ) {
    invalid(
      "This repeat pattern needs an expanded calendar export. Use daily, weekly, monthly or yearly events.",
    );
  }
  const byDay = asList(rule.byday),
    months = asList(rule.bymonth).map(Number),
    monthDays = asList(rule.bymonthday).map(Number),
    positions = asList(rule.bysetpos).map(Number);
  const startOfWeek =
    typeof rule.wkst === "number" ? rule.wkst - 1 : weekdays.indexOf(scalar(rule.wkst ?? "MO"));
  if (
    !Number.isInteger(startOfWeek) ||
    startOfWeek < 0 ||
    startOfWeek > 6 ||
    byDay.length > 50 ||
    months.length > 12 ||
    monthDays.length > 62 ||
    (monthDays.length && freq === "WEEKLY") ||
    positions.length > 732 ||
    (positions.length && !months.length && !monthDays.length && !byDay.length) ||
    positions.some((n) => !Number.isInteger(n) || !n || Math.abs(n) > 366) ||
    months.some((n) => !Number.isInteger(n) || n < 1 || n > 12) ||
    monthDays.some((n) => !Number.isInteger(n) || !n || Math.abs(n) > 31) ||
    byDay.some(
      (x) =>
        !/^([+-]?[1-5])?(MO|TU|WE|TH|FR|SA|SU)$/.test(x) ||
        (x.length > 2 && freq !== "MONTHLY" && !(freq === "YEARLY" && months.length)),
    )
  )
    invalid("This calendar repeat pattern is unsupported.");
  const bound = rule.until === undefined ? undefined : readTime(rule.until, start.zone);
  if (bound && bound.allDay !== start.allDay)
    invalid("Use the same date type for a repeat end and start.");
  const until = !bound
    ? Infinity
    : bound.allDay
      ? dayBoundary(dayAt(bound.day, 1), start.zone) - 1
      : bound.ms;
  const startDay = Number(start.day.slice(8)),
    startMonth = Number(start.day.slice(5, 7)),
    startYear = Number(start.day.slice(0, 4));
  const weekday = dayIndex(start.day),
    firstOffset = (weekday + 7 - startOfWeek) % 7;
  function applies(day: string, diff: number) {
    const year = +day.slice(0, 4),
      month = +day.slice(5, 7),
      number = +day.slice(8),
      w = dayIndex(day);
    const unit =
      freq === "DAILY"
        ? diff
        : freq === "WEEKLY"
          ? Math.floor((diff + firstOffset) / 7)
          : freq === "MONTHLY"
            ? (year - startYear) * 12 + month - startMonth
            : year - startYear;
    if (unit % interval !== 0 || (months.length && !months.includes(month))) return false;
    if (
      freq === "YEARLY" &&
      !months.length &&
      !monthDays.length &&
      !byDay.length &&
      month !== startMonth
    )
      return false;
    if (freq === "WEEKLY" && !byDay.length && w !== weekday) return false;
    if (
      (freq === "MONTHLY" || freq === "YEARLY") &&
      !monthDays.length &&
      !byDay.length &&
      number !== startDay
    )
      return false;
    if (!monthDays.length && !byDay.length) return true;
    const last = +dayAt(monthAt(day, 1), -1).slice(8);
    if (monthDays.length && !monthDays.includes(number) && !monthDays.includes(number - 1 - last))
      return false;
    return (
      !byDay.length ||
      byDay.some((spec) => {
        const position = Number(spec.slice(0, -2));
        return (
          spec.slice(-2) === weekdays[w] &&
          (!position ||
            position === Math.ceil(number / 7) ||
            position === -Math.ceil((last - number + 1) / 7))
        );
      })
    );
  }
  let after = "";
  const group = new Set<string>();
  function matches(day: string, diff: number) {
    if (!diff) return true;
    if (!applies(day, diff)) return false;
    if (!positions.length) return true;
    // Evaluate positions within a whole frequency period, before clipping
    // to DTSTART, UNTIL or the local import horizon. The last business day
    // can otherwise incorrectly move to the day where an export ends.
    if (day >= after) {
      const first =
        freq === "YEARLY"
          ? day.slice(0, 4) + "-01-01"
          : freq === "MONTHLY"
            ? monthAt(day)
            : freq === "WEEKLY"
              ? dayAt(day, -((dayIndex(day) + 7 - startOfWeek) % 7))
              : day;
      after =
        freq === "YEARLY"
          ? monthAt(first, 12)
          : freq === "MONTHLY"
            ? monthAt(first, 1)
            : dayAt(first, freq === "WEEKLY" ? 7 : 1);
      const days: string[] = [];
      for (let d = first; d < after; d = dayAt(d, 1)) {
        check();
        const n = (Date.parse(d) - Date.parse(start.day)) / DAY;
        if (!applies(d, n)) continue;
        if (!start.allDay && !instants(d, start.clock, start.zone).length) continue;
        if (start.allDay && dayBoundary(d, start.zone) === dayBoundary(dayAt(d, 1), start.zone))
          continue;
        days.push(d);
      }
      group.clear();
      for (const pos of positions) {
        const d = days.at(pos > 0 ? pos - 1 : pos);
        if (d) group.add(d);
      }
    }
    return group.has(day);
  }
  return { matches, count, until };
}
function readCalendar(raw: string, zone: string, now: number): Snapshot {
  if (
    !validZone(zone) ||
    new TextEncoder().encode(raw).length > 2 * 1024 * 1024 ||
    raw.includes("\0")
  )
    invalid("Use an iCalendar file up to 2 MB and a supported time zone.");
  const root = ICAL.parse(raw.replace(/^\uFEFF/, "").trim()) as unknown as Component;
  if (root[0] !== "vcalendar") invalid("Choose one .ics calendar file.");
  const properties = root[1];
  const fallback = field(properties, "x-wr-timezone") || zone;
  const events = root[2].filter((c) => c[0] === "vevent").map((c) => c[1]);
  const busy = root[2]
    .filter((c) => c[0] === "vfreebusy")
    .flatMap((c) => c[1].filter((p) => p[0] === "freebusy"));
  if (!events.length && !busy.length) invalid("No events or free/busy periods were found.");
  if (events.length + busy.length > 5000) invalid("Import a smaller calendar.");
  const excluded = new Map<string, Set<number>>();
  const from = now - 31 * DAY,
    through = dayAt(dateIn(now, zone), 400);
  const items: Interval[] = [];
  let ignored = 0,
    checks = 0,
    limited = false;
  const limit = dayBoundary(dayAt(through, 1), zone);
  function check() {
    if (++checks > 240000)
      invalid("This calendar has too many repeat rules. Export a shorter period.");
  }
  function add(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
      invalid("Check calendar event durations.");
    if (end === start || end < from) return;
    if (items.length >= 10000)
      invalid("This file expands to too many time ranges. Export a shorter period.");
    items.push({ start: iso(start), end: iso(end) });
  }
  const masters = new Map<string, string>();
  for (const event of events) {
    const uid = field(event, "uid"),
      dt = one(event, "dtstart");
    if (uid && dt && !one(event, "recurrence-id"))
      masters.set(uid, dt[1].tzid ?? (String(dt[3]).endsWith("Z") ? "UTC" : fallback));
  }
  for (const event of events) {
    const replacement = one(event, "recurrence-id");
    if (!replacement) continue;
    const uid = field(event, "uid");
    if (!uid || replacement[1].range) invalid("Export individual changes to recurring events.");
    const times = excluded.get(uid) ?? new Set<number>();
    times.add(time(replacement, masters.get(uid) ?? fallback).ms);
    excluded.set(uid, times);
  }
  for (const p of busy) {
    if (p[1].fbtype?.toUpperCase() === "FREE") {
      ignored++;
      continue;
    }
    for (const period of p.slice(3)) {
      const { start, end } = readPeriod(period, fallback);
      add(start, end);
    }
  }
  for (const event of events) {
    if (
      field(event, "status").toUpperCase() === "CANCELLED" ||
      field(event, "transp").toUpperCase() === "TRANSPARENT" ||
      field(event, "x-microsoft-cdo-busystatus").toUpperCase() === "FREE"
    ) {
      ignored++;
      continue;
    }
    const dt = one(event, "dtstart"),
      end = one(event, "dtend"),
      dur = one(event, "duration"),
      rule = one(event, "rrule");
    if (
      !dt ||
      (end && dur) ||
      event.filter((p) => p[0] === "rrule").length > 1 ||
      one(event, "exrule")
    )
      invalid("Check the calendar’s start, end and repeat fields.");
    const start = time(dt, fallback);
    const closing = end ? time(end, start.zone) : undefined;
    if (closing && closing.allDay !== start.allDay) invalid("A timed start requires a timed end.");
    const span: Span = closing
      ? start.allDay
        ? { days: (Date.parse(closing.day) - Date.parse(start.day)) / DAY, milliseconds: 0 }
        : { days: 0, milliseconds: closing.ms - start.ms }
      : dur
        ? duration(dur[3], start.allDay)
        : { days: start.allDay ? 1 : 0, milliseconds: 0 };
    if (span.days < 0 || span.milliseconds < 0) invalid("An event ends before it starts.");
    if (!span.days && !span.milliseconds) {
      ignored++;
      continue;
    }
    const omit = one(event, "recurrence-id")
      ? new Set<number>()
      : new Set(excluded.get(field(event, "uid")));
    for (const p of event.filter((v) => v[0] === "exdate"))
      for (const date of p.slice(3)) omit.add(readTime(date, p[1].tzid ?? start.zone).ms);
    const changes = new Map<number, number>();
    for (const p of event.filter((v) => v[0] === "rdate")) {
      for (const date of p.slice(3)) {
        if (Array.isArray(date)) {
          if (start.allDay) invalid("An all-day event requires additional calendar dates.");
          const extra = readPeriod(date, p[1].tzid ?? start.zone);
          changes.set(extra.start, extra.end);
        } else {
          const extra = readTime(date, p[1].tzid ?? start.zone);
          if (extra.allDay !== start.allDay)
            invalid("Additional dates must match the event start type.");
          if (!changes.has(extra.ms))
            changes.set(
              extra.ms,
              finish(extra.ms, start.zone, span, start.allDay ? extra.day : undefined),
            );
        }
      }
    }
    function occurrence(ms: number, day: string) {
      if (omit.has(ms) || changes.has(ms)) return;
      add(ms, finish(ms, start.zone, span, start.allDay ? day : undefined));
    }
    if (!rule) occurrence(start.ms, start.day);
    else {
      const { matches, count, until } = recurrence(rule[3] as Rule, start, check);
      let n = 0;
      const last = dateIn(Math.min(until, limit - 1), start.zone);
      for (let diff = 0; n < count; diff++) {
        check();
        const day = dayAt(start.day, diff);
        if (day > last) {
          if (until >= limit) limited = true;
          break;
        }
        if (!matches(day, diff)) continue;
        const t =
          diff === 0
            ? start.ms
            : start.allDay
              ? dayBoundary(day, start.zone)
              : instants(day, start.clock, start.zone)[0];
        if (t === undefined) continue;
        if (start.allDay && t === dayBoundary(dayAt(day, 1), start.zone)) continue;
        const ms = diff === 0 ? t : t + start.second * 1000;
        if (ms > until) break;
        if (ms >= limit) {
          limited = true;
          break;
        }
        n++;
        occurrence(ms, day);
      }
    }
    for (const [time, end] of changes) if (!omit.has(time)) add(time, end);
  }
  const intervals = coalesce(items);
  if (intervals.length > 5000) invalid("Choose a file with at most 5,000 separate busy intervals.");
  return {
    intervals,
    through: limited ? through : null,
    considered: events.length + busy.length,
    ignored,
  };
}
export function readSnapshot(text: string, zone: string, now: number) {
  try {
    return readCalendar(text, zone, now);
  } catch (error) {
    if (error instanceof CalendarError) throw error;
    return invalid("Unable to read this iCalendar file. Check the format and export again.");
  }
}
