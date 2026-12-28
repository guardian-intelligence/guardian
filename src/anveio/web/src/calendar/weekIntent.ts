import { dateIn, dayAt, iso, today, validDay } from "./time";

// A booking-calendar click carries only a suggested day and instant through
// the router. Opening the picker never schedules or saves an invitation.
export type WeekIntent = { date: string; start?: string };
declare module "@tanstack/react-router" {
  interface HistoryState {
    anveioWeek?: WeekIntent;
  }
}
export function suggestedWeek(input: WeekIntent | undefined, zone: string): WeekIntent | undefined {
  const min = today(zone);
  if (
    !input ||
    typeof input.date !== "string" ||
    !validDay(input.date) ||
    input.date < min ||
    input.date > dayAt(min, 730)
  )
    return;
  if (input.start === undefined) return { date: input.date };
  if (typeof input.start !== "string" || !input.start.endsWith(":00.000Z")) return;
  const t = Date.parse(input.start);
  if (
    !Number.isFinite(t) ||
    t <= Date.now() ||
    iso(t) !== input.start ||
    dateIn(t, zone) !== input.date
  )
    return;
  return { date: input.date, start: input.start };
}
