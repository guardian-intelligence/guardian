import * as v from "valibot";
import { workingSchedule } from "./travel";
import { inspectInvite, scheduleFor, scheduleState, validateSchedule } from "./availability";
import { calendarCoverage } from "./calendarModel";
import { invalid, parse } from "./errors";
import { inviteDraft } from "./invitePreview.server";
import {
  dateSchema,
  instant,
  int,
  scheduleSchema,
  type CalendarState,
  type Schedule,
} from "./model";
import { single, type Call } from "./request";
import type { SuggestedTimes } from "./restrictions";
import { dateIn, dayAt, dayBoundary, hm, instants, iso, MINUTE, weekdays } from "./time";

// A guest window expresses a preference in local wall time. It never
// fetches or claims to know what's on that person's calendar.
function preference(q: URLSearchParams): Schedule | undefined {
  if (!q.has("guestTimeZone")) {
    if (["guestStart", "guestEnd", "guestWeekdays"].some((key) => q.has(key)))
      invalid("Choose a guest time zone.");
    return;
  }
  const only = parse(v.picklist(["true", "false"]), q.get("guestWeekdays") ?? "true");
  const hours = parse(scheduleSchema, {
    name: "Guest hours",
    timeZone: q.get("guestTimeZone"),
    availability: [
      {
        days: only === "true" ? weekdays.slice(1, 6) : weekdays,
        startTime: q.get("guestStart") ?? "09:00",
        endTime: q.get("guestEnd") ?? "17:00",
      },
    ],
  });
  const schedule = { ...hours, id: "preference" };
  validateSchedule(schedule);
  return schedule;
}

// Prefer different local dates and a mix of early, middle and late
// appointments. Keep the earliest-finish solution if that fits more choices.
function recommend(starts: string[], zone: string, occupied: number[], duration: number) {
  const limit = 3 - occupied.length;
  const earliest: string[] = [];
  let until = -Infinity;
  for (const start of starts) {
    if (Date.parse(start) < until) continue;
    earliest.push(start);
    if (earliest.length === limit) break;
    until = Date.parse(start) + duration;
  }
  const offered = new Set(occupied.map((t) => dateIn(t, zone)));
  const picks: string[] = [];
  let pool = starts;
  while (pool.length && picks.length < limit) {
    const next = pool.find((t) => !offered.has(dateIn(t, zone))) ?? pool[0]!;
    const day = dateIn(next, zone);
    const group = pool.filter((t) => dateIn(t, zone) === day);
    const index = occupied.length + picks.length;
    const pick =
      group[index === 0 ? 0 : index === 1 ? Math.floor(group.length / 2) : group.length - 1]!;
    picks.push(pick);
    offered.add(day);
    pool = pool.filter((t) => Math.abs(Date.parse(t) - Date.parse(pick)) >= duration);
  }
  return picks.length < earliest.length ? earliest : picks.sort();
}

// A week shows the full day, including valid one-off options outside the
// default schedule. Do not return any calendar titles or attendee information.
export function previewWeek(s: CalendarState, req: Call) {
  const { q, now } = req;
  const draft = inviteDraft(s, req, []);
  const zone = draft.timeZone!;
  const first = parse(dateSchema, single(q, "from"));
  const step = parse(v.picklist([15, 30, 60]), Number(single(q, "interval") ?? 30));
  const current = dateIn(now, zone),
    last = dayAt(first, 6);
  if (last < current || first > dayAt(current, 730) || !v.is(dateSchema, last))
    invalid("Choose a week within the next two years.");
  const times: string[] = [];
  for (let i = 0; i < 7; i++) {
    const date = dayAt(first, i);
    for (let m = 0; m < 1440; m += step) {
      for (const t of instants(date, hm(m), zone)) times.push(iso(t));
    }
  }
  draft.options = times.sort();
  return inspectInvite(s, draft, now);
}

export function suggestTimes(s: CalendarState, req: Call): SuggestedTimes {
  const { q, now } = req;
  const draft = inviteDraft(s, req, []);
  const zone = draft.timeZone!;
  const startDay = parse(dateSchema, q.get("from"));
  const days = parse(int(1, 28), Number(q.get("days") ?? 14));
  const step = parse(v.picklist([15, 30, 60]), Number(q.get("interval") ?? 30));
  const current = dateIn(now, zone);
  const last = dayAt(startDay, days - 1);
  if (startDay < current || last > dayAt(current, 730) || !v.is(dateSchema, last))
    invalid("Choose a date in the next two years.");
  const selected = parse(v.pipe(v.array(instant), v.maxLength(2)), q.getAll("selected"));
  if (selected.some((t) => !t.endsWith(":00.000Z")) || new Set(selected).size !== selected.length)
    invalid("Select up to two distinct starts on whole minutes.");
  const occupied = selected.map((t) => Date.parse(t));
  const schedule = workingSchedule(s, scheduleFor(s, draft.scheduleId));
  const guest = preference(q);
  const duration = draft.lengthInMinutes * MINUTE;
  const options: string[] = [];
  // Use each real occurrence of a local minute. Even a whole date may
  // be skipped. Comparing wall strings across zones would lose folds.
  for (let day = startDay; day <= last; day = dayAt(day, 1)) {
    for (let m = 0; m < 1440; m += step) {
      for (const t of instants(day, hm(m), zone)) {
        if (
          t <= now + draft.minimumBookingNotice * MINUTE ||
          occupied.some((x) => Math.abs(t - x) < duration)
        )
          continue;
        if (
          scheduleState(schedule, t, t + duration, 0, 1) ||
          (guest && scheduleState(guest, t, t + duration, 0, 1))
        )
          continue;
        options.push(iso(t));
      }
    }
  }
  draft.options = options.sort();
  const checks = inspectInvite(s, draft, now);
  const starts = checks.filter((o) => o.available).map((o) => o.start);
  const end = dayBoundary(dayAt(last, 1), zone);
  return {
    timeZone: zone,
    scheduleTimeZone: schedule.timeZone,
    starts,
    recommended: recommend(starts, zone, occupied, duration),
    incomplete:
      end + draft.afterEventBuffer * MINUTE > calendarCoverage(s, schedule.id) ||
      checks.some((o) => o.restrictions.includes("COVERAGE")),
  };
}
