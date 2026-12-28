import type { CalendarState, Schedule, Trip } from "./model";
import { dayAt, dayBoundary, dateIn } from "./time";

type Period = Trip & { start: number; end: number };
export type WorkingSchedule = Schedule & { travel?: Period[] };

// Dates belong to the destination. A trip can start at 01:00 if the
// destination skips midnight. Never approximate the stay by N * 24h.
export function period(trip: Trip): Period {
  return {
    ...trip,
    start: dayBoundary(trip.startDate, trip.timeZone),
    end: trip.endDate === null ? Infinity : dayBoundary(dayAt(trip.endDate, 1), trip.timeZone),
  };
}

// Attach calculated boundaries only to a private copy used by the picker.
// Never modify a cached schedule or expose the owner's itinerary in a link.
export function workingSchedule(s: CalendarState, schedule: Schedule): WorkingSchedule {
  if (!schedule.isDefault || !s.travelSchedules.length) return schedule;
  return { ...schedule, travel: s.travelSchedules.map(period).sort((a, b) => a.start - b.start) };
}

export function tripForDay(schedule: WorkingSchedule, day: string) {
  return schedule.travel?.find(
    (t) => t.startDate <= day && (t.endDate === null || day <= t.endDate),
  );
}

export function workingDays(schedule: WorkingSchedule, day: string, zone: string) {
  if (!schedule.travel && zone === schedule.timeZone) return [day];
  // Civil dates can differ by two across the international date line.
  return [-2, -1, 0, 1, 2].map((n) => dayAt(day, n));
}

export function workingZoneAt(schedule: WorkingSchedule, start: number, end: number) {
  if (!schedule.travel) return schedule.timeZone;
  // Suppress both the home labels replaced by the trip and the actual
  // travel interval. Otherwise a westbound return can offer the same
  // local working day twice or allow a booking across the change.
  for (const trip of schedule.travel) {
    if (start < trip.end && end > trip.start)
      return start >= trip.start && end <= trip.end ? trip.timeZone : undefined;
  }
  if (tripForDay(schedule, dateIn(start, schedule.timeZone))) return undefined;
  return schedule.timeZone;
}
