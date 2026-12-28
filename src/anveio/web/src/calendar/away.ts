import { active, type Away, type Dashboard, type Schedule, type AbsenceNotice } from "./model";
import { dateIn, dayAt, dayBoundary, endOf, iso, MINUTE } from "./time";

export const labels = {
  unspecified: "Out of office",
  vacation: "Vacation",
  travel: "Travel",
  sick: "Sick leave",
  public_holiday: "Public holiday",
} satisfies Record<AbsenceNotice["reason"], string>;

export const symbols = {
  unspecified: "🌙",
  vacation: "🏝️",
  travel: "✈️",
  sick: "🌡️",
  public_holiday: "🎆",
} satisfies Record<AbsenceNotice["reason"], string>;

type Dates = Pick<Away, "scheduleId" | "start" | "end">;
export function absenceMatches(a: Dates, schedule: Schedule, start: number, end: number) {
  return (
    (!a.scheduleId || a.scheduleId === schedule.id) &&
    a.start <= dateIn(end - 1, schedule.timeZone) &&
    a.end >= dateIn(start, schedule.timeZone)
  );
}

// The booking window is in the link zone, whereas days away are defined
// by the schedule. Only project the common interval and explicit guest copy.
export function publicAbsences(
  away: Away[],
  schedule: Schedule,
  window: { timeZone: string; firstDay: string; lastDay: string },
) {
  const shared = away.filter((a) => a.notice && (!a.scheduleId || a.scheduleId === schedule.id));
  if (!shared.length) return [];
  const first = dayBoundary(window.firstDay, window.timeZone),
    last = dayBoundary(dayAt(window.lastDay, 1), window.timeZone);
  const notices: AbsenceNotice[] = [];
  for (const item of shared) {
    const start = Math.max(first, dayBoundary(item.start, schedule.timeZone));
    const end = Math.min(last, dayBoundary(dayAt(item.end, 1), schedule.timeZone));
    if (end > start)
      notices.push({
        start: iso(start),
        end: iso(end),
        reason: item.notice!.reason,
        note: item.notice!.note,
      });
  }
  return notices.sort((a, b) => a.start.localeCompare(b.start));
}

// A guest several time zones away may still have openings on either
// side of the absence. Never label a partial day as completely closed.
export function awayOn(notices: AbsenceNotice[], day: string, zone: string) {
  if (!notices.length) return;
  const at = iso(dayBoundary(day, zone)),
    end = iso(dayBoundary(dayAt(day, 1), zone));
  if (at === end) return;
  return notices.find((n) => n.start <= at && n.end >= end);
}

export function absenceImpact(
  state: Pick<Dashboard, "bookings" | "events" | "schedules">,
  a: Dates,
  now: number,
) {
  const schedule = (id: string | null | undefined) =>
    state.schedules.find((s) => (id ? s.id === id : s.isDefault));
  const events = new Map(state.events.map((e) => [e.id, e]));
  const hits = (id: string, start: string, end: string) => {
    const e = events.get(id);
    const target = schedule(e?.scheduleId);
    return (
      e?.mode === "personal" &&
      target &&
      absenceMatches(a, target, Date.parse(start), Date.parse(end))
    );
  };
  const meetings = state.bookings.filter(
    (b) => active(b) && Date.parse(b.end) > now && hits(b.eventTypeId, b.start, b.end),
  );
  const options = state.events.flatMap((e) =>
    !e.enabled || e.consumed || !e.options || (e.expiresAt && Date.parse(e.expiresAt) <= now)
      ? []
      : e.options.flatMap((start) => {
          const end = endOf(start, e.lengthInMinutes);
          return Date.parse(start) > now + e.minimumBookingNotice * MINUTE && hits(e.id, start, end)
            ? [{ id: e.id, title: e.title, start, end }]
            : [];
        }),
  );
  const byStart = (a: { start: string }, b: { start: string }) => a.start.localeCompare(b.start);
  return { meetings: meetings.sort(byStart), options: options.sort(byStart) };
}
