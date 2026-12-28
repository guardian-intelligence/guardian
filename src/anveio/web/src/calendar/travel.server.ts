import { scheduleFor } from "./availability";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { idSchema, tripSchema, type CalendarState, type TravelPlan, type Trip } from "./model";
import { unknown, type Call } from "./request";
import { dateIn, dayBoundary } from "./time";
import { period } from "./travel";

export function travelPlan(s: CalendarState, now: number): TravelPlan {
  const base = scheduleFor(s, null);
  const items = s.travelSchedules
    .filter((t) => period(t).end > now)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const current = items.find((t) => period(t).start <= now);
  return {
    scheduleId: base.id,
    baseTimeZone: base.timeZone,
    currentTimeZone: current?.timeZone ?? base.timeZone,
    items,
  };
}

export function travelRoutes(s: CalendarState, req: Call) {
  const { parts, method, body, now } = req;
  const ref = parts[2] === undefined ? undefined : parse(idSchema, parts[2]);
  const plan = travelPlan(s, now);
  const saved = ref
    ? requireValue(
        plan.items.find((t) => t.id === ref),
        "This trip has ended or no longer exists.",
      )
    : undefined;
  if (method === "GET") return saved ?? plan;
  if (saved) {
    if (method !== "DELETE" && method !== "PATCH") return unknown();
    const tag = req.headers.get("if-match");
    if (tag !== String(saved.version) && tag !== '"' + saved.version + '"')
      fail(412, "outdated", "The trip has changed. Reload the schedule and try again.");
    if (method === "DELETE") {
      s.travelSchedules = s.travelSchedules.filter((t) => t.id !== ref);
      return saved;
    }
  } else if (method !== "POST") return unknown();
  const prior = saved && {
    startDate: saved.startDate,
    endDate: saved.endDate,
    timeZone: saved.timeZone,
  };
  const trip: Trip = {
    ...parse(tripSchema, { ...prior, ...body }),
    id: saved?.id ?? crypto.randomUUID(),
    version: (saved?.version ?? 0) + 1,
  };
  if (trip.endDate !== null && trip.endDate < trip.startDate)
    invalid("The last day must be on or after the first day.");
  const span = period(trip);
  if (
    dateIn(span.start, trip.timeZone) !== trip.startDate ||
    (trip.endDate &&
      dateIn(dayBoundary(trip.endDate, trip.timeZone), trip.timeZone) !== trip.endDate)
  )
    invalid("One of those dates does not exist in this time zone.");
  const sameStart = saved?.startDate === trip.startDate && saved.timeZone === trip.timeZone;
  if ((!sameStart && trip.startDate < dateIn(now, plan.baseTimeZone)) || span.end <= now)
    invalid("Choose today or a future date.");
  for (const other of s.travelSchedules) {
    if (other.id === trip.id) continue;
    const p = period(other);
    if (
      ((!other.endDate || trip.startDate <= other.endDate) &&
        (!trip.endDate || other.startDate <= trip.endDate)) ||
      (span.start < p.end && span.end > p.start)
    )
      conflict("Trips cannot overlap. Check the dates and time zones.");
  }
  s.travelSchedules = s.travelSchedules.filter((t) => t.id !== ref);
  s.travelSchedules.push(trip);
  return trip;
}
