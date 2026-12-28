import { dayAt, dayBoundary } from "./time";
import type { CalendarState } from "./model";
export type Interval = { start: string; end: string };
// Request-scoped provider data. Keep it out of storage and public JSON.
export const externalCalendar = new WeakMap<
  CalendarState,
  {
    intervals: Interval[];
    include: (start: number, end: number) => void;
  }
>();
export function externalBusy(s: CalendarState, start: number, end: number) {
  const provider = externalCalendar.get(s);
  if (!provider) return false;
  provider.include(start, end);
  return intersects(provider.intervals, new Date(start).toISOString(), new Date(end).toISOString());
}
export type Snapshot = {
  intervals: Interval[];
  through: string | null;
  considered: number;
  ignored: number;
};
export type CalendarSource = {
  id: string;
  name: string;
  timeZone: string;
  scheduleId: string | null;
  integration: "anveio" | "ics-feed";
  version: number;
  selected: boolean;
  updatedAt: string;
  importedAt?: string | null;
  snapshot: Snapshot | null;
};
export type LocalCalendarEntry = Interval & {
  id: string;
  sourceId: string;
  title: string;
  description: string;
  location: string;
  updatedAt: string;
  status: "confirmed" | "tentative" | "cancelled";
  version: number;
};
export interface ConnectionState {
  calendarSources: CalendarSource[];
  calendarAssignments: { id: string; sourceId: string }[];
  calendarEntries: LocalCalendarEntry[];
  destinations: { id: string; sourceId: string }[];
}
export type CalendarInfo = Omit<CalendarSource, "snapshot"> & {
  readOnly: boolean;
  externalId: string;
  count: number;
  through: string | null;
  primary: boolean;
};
export type ConnectionSummary = {
  externalConflictCheck?: "google";
  privateCopies?: "google";
  googleSync?: boolean;
  connectedCalendars: CalendarInfo[];
  destinationCalendar: CalendarInfo;
};
export const primaryId = "anveio";
export function destination(s: ConnectionState) {
  return s.destinations.find((d) => d.id === "default")?.sourceId ?? primaryId;
}
export function sourceIntervals(
  s: Pick<CalendarState, "calendarEntries" | "calendarSources">,
  source: CalendarSource,
): Interval[] {
  if (source.snapshot) return source.snapshot.intervals;
  return s.calendarEntries
    .filter((row) => row.sourceId === source.id && row.status !== "cancelled")
    .map(({ start, end }) => ({ start, end }));
}
// Only recurring files whose future was truncated impose an end date.
// An unselected source or a schedule-specific file on another schedule
// cannot limit bookings here. Through is inclusive in the import zone.
export function calendarCoverage(s: Pick<ConnectionState, "calendarSources">, scheduleId: string) {
  let until = Infinity;
  for (const c of s.calendarSources) {
    const through = c.snapshot?.through;
    if (through && c.selected && (!c.scheduleId || c.scheduleId === scheduleId))
      until = Math.min(until, dayBoundary(dayAt(through, 1), c.timeZone));
  }
  return until;
}
export function conflictsFor(
  s: Pick<CalendarState, "calendarEntries" | "calendarSources">,
  scheduleId: string,
) {
  const rows = s.calendarSources
    .filter((x) => x.selected && (!x.scheduleId || x.scheduleId === scheduleId))
    .flatMap((x) => sourceIntervals(s, x));
  for (const entry of s.calendarEntries)
    if (entry.sourceId === primaryId && entry.status !== "cancelled")
      rows.push({ start: entry.start, end: entry.end });
  return coalesce(rows);
}
export function coalesce(items: Interval[]) {
  const merged: Interval[] = [];
  for (const { start, end } of items.slice().sort((a, b) => a.start.localeCompare(b.start))) {
    const prev = merged.at(-1);
    if (prev && prev.end >= start) {
      if (end > prev.end) prev.end = end;
    } else merged.push({ start, end });
  }
  return merged;
}
export function intersects(items: Interval[], start: string, end: string) {
  // Merged intervals do not overlap. Find the first possible intersection.
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid]!.end <= start) lo = mid + 1;
    else hi = mid;
  }
  return lo < items.length && items[lo]!.start < end;
}

export const blockLabels = {
  busy: "Blocked time",
  away: "Out of office",
  calendar: "Personal calendar",
  imported: "Imported busy time",
  google: "Google busy time",
  option: "Reserved option",
  hold: "Temporary hold",
  buffer: "Meeting buffer",
  event: "Published event",
} as const;
export type AgendaBlock = Interval & {
  uid: string;
  kind: keyof typeof blockLabels;
  title: string;
  scheduleId?: string;
  inviteId?: string;
  bookingUid?: string;
  expiresAt?: string;
};
export type Agenda = { blocks: AgendaBlock[]; coverage: { name: string; through: string }[] };

export type CopyAction = "add" | "move" | "remove" | "check" | "forget";
export type CopyItem = {
  uid: string;
  title: string;
  current: Interval | null;
  saved: Interval | null;
  status: CopyAction | "copied" | "working" | "differentCalendar";
  revision: string;
};
export type CopyList = { enabled: boolean; items: CopyItem[] };
