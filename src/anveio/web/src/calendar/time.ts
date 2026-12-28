// A day is a wall-calendar date. A slot is an absolute instant. Never parse
// a wall time in the server's (or browser's) implicit timezone.
export const MINUTE = 60_000;
export const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
const pad = (n: number) => String(n).padStart(2, "0");
export function dayAt(day: string, plus = 0) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + plus);
  return d.toISOString().slice(0, 10);
}
export function validDay(date: string) {
  return (
    /^20\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && dayAt(date) === date
  );
}
export function monthAt(day: string, delta = 0) {
  const date = new Date(day.slice(0, 7) + "-01T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 10);
}
export function dayIndex(ymd: string) {
  return new Date(ymd + "T12:00:00Z").getUTCDay();
}
export function weekStartIndex(name: string) {
  return Math.max(
    0,
    weekdays.findIndex((d) => d === name),
  );
}
// Shared by the visible grids, saved filters and booking-limit periods.
export function weekOffset(day: string, start: string) {
  return (dayIndex(day) + 7 - weekStartIndex(start)) % 7;
}
// Keep the current week and several bookable weeks on screen when a month
// is almost over. Other months preserve their conventional first-day offset.
export function monthGrid(month: string, current: string, weekStart: string) {
  const first = monthAt(month),
    next = monthAt(first, 1);
  const before = (day: string) => weekOffset(day, weekStart);
  const rolling = monthAt(current) === first && dayAt(current, 14) >= next;
  const origin = rolling ? dayAt(current, -before(current) - 7) : first;
  const length = rolling ? 35 : Number(dayAt(next, -1).slice(-2));
  return {
    offset: rolling ? 0 : before(first),
    dates: Array.from({ length }, (_, i) => dayAt(origin, i)),
  };
}
export function minutes(hhmm: string) {
  return +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
}
export function hm(min: number) {
  return pad(Math.floor(min / 60)) + ":" + pad(min % 60);
}
export function iso(t: number) {
  return new Date(t).toISOString();
}
const cache = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string, opts: Intl.DateTimeFormatOptions) {
  const key = zone + JSON.stringify(opts);
  let fmt = cache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, ...opts });
    if (cache.size > 256) cache.clear();
    cache.set(key, fmt);
  }
  return fmt;
}
export function validZone(zone: string) {
  if (!/^[\w+./-]{1,80}$/.test(zone) || /^[+-]/.test(zone)) return false;
  try {
    formatter(zone, {});
    return true;
  } catch {
    return false;
  }
}
export const zones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
// IANA tzdb 2026f withdrew the 2026-11 and 2027-03 clock changes in Cuba.
// Node and browsers with 2026e or older still apply them. Keep this correction
// bounded to the affected season, including the Cuba alias. Retire it when
// every supported runtime ships 2026f or newer.
// https://data.iana.org/time-zones/tzdb/NEWS
const havanaStart = Date.parse("2026-11-01T04:00:00Z");
const havanaEnd = Date.parse("2027-03-14T05:00:00Z");
let oldHavana: boolean | undefined;
function displayZone(ms: number, zone: string) {
  if (ms >= havanaStart && ms < havanaEnd && /^(america\/havana|cuba)$/i.test(zone)) {
    oldHavana ??=
      formatter("America/Havana", { hour: "2-digit", hourCycle: "h23" }).format(
        Date.parse("2027-01-01T04:00:00Z"),
      ) === "23";
    if (oldHavana) return "Etc/GMT+4";
  }
  return zone;
}
function intlWall(t: number, zone: string) {
  const parts = formatter(displayZone(t, zone), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(t));
  const val = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    date: val("year") + "-" + val("month") + "-" + val("day"),
    time: val("hour") + ":" + val("minute"),
  };
}
// On an ordinary UTC day all 1,440 minutes share an offset. Cache this
// conversion for the lifetime of a bounded number of day/zone pairs.
// Transition days always use Intl for each instant, including both folds.
const DAY = 1440 * MINUTE;
const dayOffsets = new Map<string, number | null>();
export function offsetOf(t: number, zone: string) {
  const local = intlWall(t, zone);
  // intlWall reports a minute. Seconds and milliseconds in a source file
  // must not be mistaken for a change in the UTC offset.
  return Date.parse(local.date + "T" + local.time + ":00Z") - Math.floor(t / MINUTE) * MINUTE;
}
export function wall(t: number | string, zone: string) {
  const ms = typeof t === "number" ? t : Date.parse(t);
  const start = Math.floor(ms / DAY) * DAY;
  const key = zone + "@" + start;
  let offset = dayOffsets.get(key);
  if (offset === undefined) {
    const first = offsetOf(start, zone);
    offset = first === offsetOf(start + DAY - MINUTE, zone) ? first : null;
    if (dayOffsets.size >= 4096) dayOffsets.clear();
    dayOffsets.set(key, offset);
  }
  if (offset === null) return intlWall(ms, zone);
  const value = iso(ms + offset);
  return { date: value.slice(0, 10), time: value.slice(11, 16) };
}
export function dateIn(t: number | string, zone: string) {
  return wall(t, zone).date;
}
export const today = (zone: string) => dateIn(Date.now(), zone);
const offsets = new Map<string, number[]>();
// Test the offsets either side of a transition, then round trip. A gap
// has no solutions. Both occurrences in a fall-back fold remain selectable.
export function instants(date: string, time: string, zone: string) {
  const minute = minutes(time);
  if (!Number.isInteger(minute) || minute < 0 || minute >= 1440 || hm(minute) !== time) return [];
  const base = Date.parse(date + "T00:00:00Z");
  const key = date + zone;
  let candidates = offsets.get(key);
  if (!candidates) {
    if (!Number.isFinite(base) || iso(base).slice(0, 10) !== date) return [];
    candidates = [
      ...new Set(
        [-24, 0, 12, 24, 48].map((hours) => {
          const sample = base + hours * 60 * MINUTE;
          const local = wall(sample, zone);
          return Date.parse(local.date + "T" + local.time + ":00Z") - sample;
        }),
      ),
    ];
    if (offsets.size >= 4096) offsets.clear();
    offsets.set(key, candidates);
  }
  if (candidates.length === 1) return [base + minute * MINUTE - candidates[0]!];
  return candidates
    .map((offset) => base + minute * MINUTE - offset)
    .filter((t) => {
      const local = wall(t, zone);
      return local.date === date && local.time === time;
    })
    .sort((a, b) => a - b);
}
// A civil day can start after 00:00 or be skipped entirely. Map a skipped
// day to the following boundary so it consumes no real time. For a midnight
// fold we consistently use its first occurrence.
export function dayBoundary(day: string, zone: string) {
  for (let delta = 0; delta < 2; delta++) {
    const date = delta ? dayAt(day, 1) : day;
    for (let i = 0; i < 1440; i++) {
      const start = instants(date, hm(i), zone)[0];
      if (start !== undefined) return start;
    }
  }
  throw new RangeError("No day boundary in this time zone");
}
export function dayLabel(
  day: string,
  style: "long" | "short" | "compact" | "month" | "full" = "short",
) {
  return formatter(
    "UTC",
    style === "month"
      ? { month: "long", year: "numeric" }
      : style === "short" || style === "compact"
        ? {
            weekday: "short",
            month: "short",
            day: "numeric",
            ...(style === "compact" ? { year: "numeric" as const } : {}),
          }
        : style === "long"
          ? { weekday: "long", month: "long", day: "numeric" }
          : { dateStyle: "full" },
  ).format(new Date(day + "T12:00:00Z"));
}
export function clock(t: number | string, zone: string, h24 = false, abbr = false) {
  const ms = typeof t === "number" ? t : Date.parse(t);
  return formatter(displayZone(ms, zone), {
    hour: h24 ? "2-digit" : "numeric",
    minute: "2-digit",
    hourCycle: h24 ? "h23" : "h12",
    ...(abbr ? { timeZoneName: "short" } : {}),
  })
    .format(new Date(t))
    .replace(" AM", "am")
    .replace(" PM", "pm");
}
function changeLabel(minutes: number) {
  const size = Math.abs(minutes);
  const amount =
    size % 60 === 0 ? (size === 60 ? "1 hour" : size / 60 + " hours") : size + " minutes";
  return " · Clocks move " + (minutes < 0 ? "back " : "forward ") + amount;
}

export function rangeLabel(
  start: string,
  end: string,
  zone: string,
  h24 = false,
  style: "compact" | "full" = "full",
) {
  return dayLabel(dateIn(start, zone), style) + " · " + clockRange(start, end, zone, h24, style);
}
export function clockRange(
  start: string,
  end: string,
  zone: string,
  h24 = false,
  style: "compact" | "full" = "full",
) {
  const day = dateIn(start, zone),
    until = dateIn(end, zone);
  const shift = (offsetOf(Date.parse(end), zone) - offsetOf(Date.parse(start), zone)) / MINUTE;
  return (
    clock(start, zone, h24, !!shift) +
    " – " +
    (day === until ? "" : dayLabel(until, style) + " ") +
    clock(end, zone, h24, true) +
    (shift && style === "full" ? changeLabel(shift) : "")
  );
}
export function endOf(start: string, duration: number) {
  return iso(Date.parse(start) + duration * MINUTE);
}
export function nthDate(day: string, frequency: "weekly" | "monthly" | "yearly", n: number) {
  if (frequency === "weekly") return dayAt(day, n * 7);
  const first = monthAt(day, frequency === "monthly" ? n : n * 12);
  const last = dayAt(monthAt(first, 1), -1);
  return first.slice(0, 8) + (day.slice(8) < last.slice(8) ? day.slice(8) : last.slice(8));
}
