import { dayAt, iso, wall, weekOffset, dateIn, hm, instants, MINUTE, monthAt } from "./time";
import { active, type Booking, type Profile } from "./model";
import type { GridMeeting, GridLink } from "./bookingViews";
type Entry = { uid: string; start: string; end: string };

export type CalendarSpan = "Day" | "Week" | "Month";
export function calendarPeriod(date: string, span: CalendarSpan, weekStart: Profile["weekStart"]) {
  const first = span === "Month" ? monthAt(date) : date;
  const offset = weekOffset(first, weekStart);
  const left = span === "Day" ? date : dayAt(first, -offset);
  const count =
    span === "Day"
      ? 1
      : span === "Week"
        ? 7
        : Math.ceil((offset + Number(dayAt(monthAt(first, 1), -1).slice(-2))) / 7) * 7;
  return Array.from({ length: count }, (_, i) => dayAt(left, i));
}
export function byDay<T extends Entry>(rows: T[], dates: string[], zone: string) {
  const result = new Map(dates.map((date) => [date, [] as T[]]));
  for (const b of rows) {
    const start = dateIn(b.start, zone),
      last = dateIn(Date.parse(b.end) - 1, zone);
    if (start > dates.at(-1)! || last < dates[0]!) continue;
    for (const date of dates) if (date >= start && date <= last) result.get(date)!.push(b);
  }
  for (const items of result.values())
    items.sort(
      (a, b) =>
        a.start.localeCompare(b.start) || b.end.localeCompare(a.end) || a.uid.localeCompare(b.uid),
    );
  return result;
}

type Tick = { minute: number; repeat: boolean };
type Gap = { start: number; end: number };
type Column = {
  date: string;
  index: Map<number, number>;
  gaps: Gap[];
  times: (number | undefined)[];
  first: number;
  last: number;
  rows: number;
};
export type CalendarAxis = { ticks: Tick[]; columns: Column[] };
const normal = 1440;

// Share the same wall-clock labels across the week. Give a repeated range
// its own rows in chronological order and shade missing times. A 30-minute
// transition and a day skipped entirely both work without a fixed UTC offset.
export function calendarAxis(days: string[], zone: string): CalendarAxis {
  const folded = new Set<number>();
  const sources = days.map((date) => {
    const start = instants(date, "00:00", zone),
      end = instants(date, "23:59", zone);
    if (start.length === 1 && end.length === 1 && end[0]! - start[0]! === (normal - 1) * MINUTE)
      return (tick: Tick) => (tick.repeat ? undefined : start[0]! + tick.minute * MINUTE);
    const table = Array.from({ length: normal }, (_, i) => {
      const options = instants(date, hm(i), zone);
      if (options.length > 1) folded.add(i);
      return options;
    });
    return (tick: Tick) => table[tick.minute]![tick.repeat ? 1 : 0];
  });
  const ticks: Tick[] = [];
  for (let i = 0; i < normal; i++) {
    ticks.push({ minute: i, repeat: false });
    if (folded.has(i) && !folded.has(i + 1)) {
      let k = i;
      while (folded.has(k - 1)) k--;
      for (; k <= i; k++) ticks.push({ minute: k, repeat: true });
    }
  }
  const columns = sources.map((source, i) => {
    const index = new Map<number, number>(),
      gaps: Gap[] = [];
    let first = Infinity,
      last = -Infinity;
    const times = ticks.map(source);
    times.forEach((time, row) => {
      if (time === undefined) {
        const gap = gaps.at(-1);
        if (gap && gap.end === row) gap.end++;
        else gaps.push({ start: row, end: row + 1 });
      } else {
        index.set(time, row);
        first = Math.min(first, time);
        last = Math.max(last, time);
      }
    });
    return { date: days[i]!, index, first, last, gaps, times, rows: ticks.length };
  });
  return { ticks, columns };
}

export const minRows = 23;
export type PlacedBooking<T extends Entry> = {
  booking: T;
  top: number;
  start: number;
  end: number;
  lane: number;
  width: number;
};
export function positions<T extends Entry>(bookings: T[], column: Column) {
  const entries: PlacedBooking<T>[] = [];
  for (const booking of bookings) {
    const start = column.index.get(
      Math.max(Math.floor(Date.parse(booking.start) / MINUTE) * MINUTE, column.first),
    );
    const last = column.index.get(
      Math.min((Math.ceil(Date.parse(booking.end) / MINUTE) - 1) * MINUTE, column.last),
    );
    if (start === undefined || last === undefined) continue;
    entries.push({
      booking,
      start,
      top: Math.min(start, column.rows - minRows),
      end: last + 1,
      lane: 0,
      width: 1,
    });
  }
  // Expand an entire cluster to the same width. Keep a minimum clickable
  // height for short bookings when assigning lanes.
  entries.sort((a, b) => a.start - b.start || b.end - a.end);
  let from = 0,
    through = -1;
  const ends: number[] = [];
  function finish(limit: number) {
    for (let i = from; i < limit; i++) entries[i]!.width = ends.length;
    from = limit;
    ends.length = 0;
  }
  entries.forEach((entry, i) => {
    if (entry.top >= through) finish(i);
    const free = ends.findIndex((t) => t <= entry.top);
    entry.lane = free < 0 ? ends.length : free;
    const edge = Math.max(entry.end, entry.top + minRows);
    ends[entry.lane] = edge;
    through = Math.max(through, edge);
  });
  finish(entries.length);
  return entries;
}

// Only personal, single meetings have an unambiguous target in a time grid.
// A one-off stays constrained to its exact instants, even across a clock change.
export function offeredStarts(booking: Booking | GridMeeting, event: GridLink) {
  return booking.replacementOptions ?? booking.timeOptions?.starts ?? event.options;
}
export function dragEligible(
  b: Booking | GridMeeting,
  e: GridLink | undefined,
  now: number,
): e is GridLink {
  if (
    !e?.enabled ||
    e.mode !== "personal" ||
    e.teamId ||
    !active(b) ||
    ("multi" in b ? b.multi : b.seatUid || b.sequenceBooking || b.seriesId || b.discovery) ||
    Date.parse(b.start) <= now
  )
    return false;
  const options = offeredStarts(b, e);
  return !options || options.some((t) => t !== b.start && Date.parse(t) > now);
}

export type DropTarget = { start: string; end: string; index: number; top: number; height: number };
export function targetTime(
  axis: CalendarAxis,
  point: { index: number; row: number },
  sourceRow: number,
  booking: Booking | GridMeeting,
  event: GridLink,
): DropTarget | undefined {
  const col = axis.columns[point.index];
  if (!col) return;
  const options = offeredStarts(booking, event);
  // Snap relative to the original minute. Moving a 10:05 appointment a day
  // sideways preserves :05. The inverse map excludes gaps and identifies folds.
  let row = sourceRow + Math.round((point.row - sourceRow) / 15) * 15;
  if (options) {
    const closest = options
      .map((t) => col.index.get(Date.parse(t)))
      .filter((r): r is number => r !== undefined)
      .sort((a, b) => Math.abs(point.row - a) - Math.abs(point.row - b))[0];
    if (closest === undefined || Math.abs(point.row - closest) > 12) return;
    row = closest;
  }
  const ms = col.times[row];
  if (ms === undefined) return;
  const end = ms + booking.lengthInMinutes * MINUTE;
  const last = col.index.get(Math.min(end - MINUTE, col.last));
  if (last === undefined) return;
  return {
    index: point.index,
    start: iso(ms),
    end: iso(end),
    top: Math.min(row, col.rows - minRows),
    height: Math.max(minRows, last + 1 - row),
  };
}
export function keyboardTime(
  booking: Booking | GridMeeting,
  event: GridLink,
  zone: string,
  key: string,
) {
  const forward = key === "ArrowRight" || key === "ArrowDown";
  const options = offeredStarts(booking, event);
  if (options) {
    const starts = [...options].sort();
    return forward
      ? starts.find((t) => t > booking.start)
      : starts.reverse().find((t) => t < booking.start);
  }
  const start = Date.parse(booking.start);
  if (key === "ArrowUp" || key === "ArrowDown") return iso(start + (forward ? 15 : -15) * MINUTE);
  const w = wall(start, zone);
  const inst = instants(dayAt(w.date, forward ? 1 : -1), w.time, zone)[0];
  return inst === undefined ? undefined : iso(inst);
}
