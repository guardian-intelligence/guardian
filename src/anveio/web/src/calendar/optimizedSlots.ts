import { externalCalendar } from "./calendarModel";
import { presents } from "./eventModel";
import type { CalendarState, EventType, Schedule } from "./model";
import { tripForDay, workingDays, workingZoneAt, type WorkingSchedule } from "./travel";
import { dateIn, hm, instants, MINUTE, minutes, wall } from "./time";

type Span = { start: number; end: number };
type Person = { id: string; schedule: WorkingSchedule };
type Meeting = { pre: number; post: number; hostIds: string[]; start: number; eventTypeId: string };
type Window = { startTime: string; endTime: string };
type Conflicts = Map<string, { start: string; end: string }[]>;
const byStart = (a: Span, b: Span) => a.start - b.start;
const ceil = (value: number) => Math.ceil(value / MINUTE) * MINUTE;

// Work in absolute time once we know the host's actual working windows.
// For the rare window whose endpoints cross an offset transition, enumerate
// just that window's wall minutes so gaps and repeated times remain distinct.
function spans(day: string, w: Window, zone: string, offset: number): Span[] {
  const first = minutes(w.startTime) + offset,
    end = minutes(w.endTime);
  if (first >= end) return [];
  const starts = instants(day, hm(first), zone),
    ends = instants(day, hm(end - 1), zone);
  if (
    starts.length === 1 &&
    ends.length === 1 &&
    ends[0]! - starts[0]! === (end - first - 1) * MINUTE
  )
    return [{ start: starts[0]!, end: ends[0]! + MINUTE }];
  const times: number[] = [];
  for (let m = first; m < end; m++) times.push(...instants(day, hm(m), zone));
  const result: Span[] = [];
  for (const t of times.sort((a, b) => a - b)) {
    const tail = result.at(-1);
    if (tail && t === tail.end) tail.end += MINUTE;
    else result.push({ start: t, end: t + MINUTE });
  }
  return result;
}
function subtract(hours: Span[], busy: Span[], after: number) {
  const result: Span[] = [];
  for (const window of hours) {
    let start = Math.max(after, window.start);
    for (const b of busy) {
      if (b.end <= start) continue;
      if (b.start >= window.end) break;
      if (b.start > start) result.push({ start, end: b.start });
      start = Math.max(start, b.end);
      if (start >= window.end) break;
    }
    if (start < window.end) result.push({ start, end: window.end });
  }
  return result;
}
function intersection(a: Span[], b: Span[]) {
  const result: Span[] = [];
  let i = 0,
    j = 0;
  while (i < a.length && j < b.length) {
    const left = a[i]!,
      right = b[j]!;
    const start = Math.max(left.start, right.start),
      end = Math.min(left.end, right.end);
    if (start < end) result.push({ start, end });
    if (left.end < right.end) i++;
    else j++;
  }
  return result;
}

// Keep the maximum number of interval starts. Spend only the unused time
// at the end of a range on rounding in the active zone.
function place(
  free: Span,
  zone: string,
  step: number,
  length: number,
  offset: number,
  grid: Set<number>,
  day: string,
  personal: WorkingSchedule | undefined,
) {
  const first = ceil(free.start);
  const last = free.end - length * MINUTE;
  if (first > last) return;
  const spare = (last - first) % (step * MINUTE);
  const localZone = personal?.travel
    ? workingZoneAt(personal, first, first + length * MINUTE)
    : zone;
  if (!localZone) return;
  const localMinute = minutes(wall(first, localZone).time) - offset;
  let start = first;
  const natural = [60, 30, 15, 5].find((n) => step % n === 0) ?? 5;
  for (const unit of [natural, 15, 5]) {
    if (unit > natural) continue;
    const extra = ((unit - (localMinute % unit)) % unit) * MINUTE;
    if (extra <= spare) {
      start += extra;
      break;
    }
  }
  for (let t = start; t <= last; t += step * MINUTE) if (dateIn(t, zone) === day) grid.add(t);
}
type Options = {
  s: CalendarState;
  e: EventType;
  now: number;
  length: number;
  zone: string;
  hosts: Person[];
  occupied: Meeting[];
  protectedOptions: { pre: number; post: number }[];
  calendarConflicts: Conflicts;
  windows: (s: Schedule, day: string) => Window[];
};
export function optimizedGrid({
  s,
  e,
  now,
  length,
  zone,
  hosts,
  occupied,
  protectedOptions,
  calendarConflicts,
  windows,
}: Options) {
  const notice = (Math.floor(now / MINUTE) + e.minimumBookingNotice + 1) * MINUTE;
  const activeSeats = e.seats ? occupied.filter((b) => b.eventTypeId === e.id) : [];
  const required = new Set(e.fixedHostIds);
  const step = e.slotInterval ?? length;
  const people = hosts.map((h) => {
    const blocks: Span[] = [];
    function block(start: number, end: number) {
      blocks.push({
        start: start - e.afterEventBuffer * MINUTE,
        end: end + e.beforeEventBuffer * MINUTE,
      });
    }
    for (const busy of s.busy)
      if (!busy.scheduleId || busy.scheduleId === h.schedule.id)
        block(Date.parse(busy.start), Date.parse(busy.end));
    for (const other of occupied) if (other.hostIds.includes(h.id)) block(other.pre, other.post);
    for (const conflict of calendarConflicts.get(h.schedule.id) ?? [])
      block(Date.parse(conflict.start), Date.parse(conflict.end));
    if (h.id === "owner") for (const intent of protectedOptions) block(intent.pre, intent.post);
    for (const event of s.gatherings)
      if (event.state === "published" && presents(event, h.id))
        for (const x of event.sessions)
          if (!x.cancelledAt) block(Date.parse(x.startTime), Date.parse(x.endTime));
    for (const a of s.hostAbsences)
      if (a.hostId === h.id) blocks.push({ start: Date.parse(a.start), end: Date.parse(a.end) });
    blocks.sort(byStart);
    const cache = new Map<string, Span[]>();
    const localHours = (local: string) => {
      const saved = cache.get(local);
      if (saved) return saved;
      const trip = tripForDay(h.schedule, local);
      const windowsHere = windows(h.schedule, local)
        .flatMap((w) => spans(local, w, trip?.timeZone ?? h.schedule.timeZone, e.offsetStart))
        .sort(byStart);
      const ranges =
        !trip && h.schedule.travel ? subtract(windowsHere, h.schedule.travel, notice) : windowsHere;
      const provider = h.id === "owner" ? externalCalendar.get(s) : undefined;
      if (provider)
        for (const range of ranges)
          provider.include(
            range.start - e.beforeEventBuffer * MINUTE,
            range.end + e.afterEventBuffer * MINUTE,
          );
      const free = subtract(ranges, blocks, notice);
      cache.set(local, free);
      return free;
    };
    const hours = (day: string) => {
      return workingDays(h.schedule, day, zone).flatMap(localHours).sort(byStart);
    };
    return { hours, required: e.mode !== "roundRobin" || required.has(h.id) };
  });
  return (day: string) => {
    const grid = new Set<number>();
    let common: Span[] | undefined;
    const rotations: Span[][] = [];
    for (const person of people) {
      const hours = person.hours(day);
      if (person.required) common = common ? intersection(common, hours) : hours;
      else rotations.push(hours);
    }
    const ranges = rotations.length
      ? rotations.flatMap((r) => (common ? intersection(common, r) : r))
      : (common ?? []);
    for (const span of ranges)
      place(
        span,
        zone,
        step,
        length,
        e.offsetStart,
        grid,
        day,
        e.mode === "personal" ? hosts[0]?.schedule : undefined,
      );
    // Existing sessions can still accept another seat, regardless of a
    // newly optimized grid. Normal capacity and conflict checks still run.
    for (const b of activeSeats) if (dateIn(b.start, zone) === day) grid.add(b.start);
    return grid;
  };
}
