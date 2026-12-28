import { createHash } from "node:crypto";
import * as v from "valibot";
import { calendarCoverage, externalCalendar } from "./calendarModel";
import { scheduleFor, validateSchedule } from "./availability";
import { conflict, fail, invalid, parse } from "./errors";
import {
  profileSchema,
  scheduleSchema,
  slugSchema,
  zoneSchema,
  line,
  type CalendarState,
} from "./model";
import { unknown, type Call } from "./request";
import { iso } from "./time";

const summary = (s: CalendarState) => ({
  username: s.profile.username,
  completedOnboarding: s.onboarding.length > 0,
});

export function setupDetails(s: CalendarState) {
  const { name, timeZone, weekStart } = s.profile;
  const schedule = scheduleFor(s, null);
  const { availability, id } = schedule;
  const hasLinks = s.events.some((e) => !e.options && e.mode === "personal");
  const version = createHash("sha256")
    .update(
      JSON.stringify([summary(s), name, timeZone, weekStart, id, schedule.version ?? 1, hasLinks]),
    )
    .digest("base64url");
  const end = calendarCoverage(s, id);
  return {
    ...summary(s),
    version,
    name,
    timeZone,
    weekStart,
    hasLinks,
    schedule: {
      name: schedule.name,
      timeZone: schedule.timeZone,
      availability,
      overrides: schedule.overrides.length,
    },
    imported: s.calendarSources.filter(
      (c) => c.selected && c.snapshot && (!c.scheduleId || c.scheduleId === id),
    ).length,
    liveCheck: externalCalendar.has(s),
    coverageEnd: Number.isFinite(end) ? iso(end) : null,
  };
}
export type SetupDetails = ReturnType<typeof setupDetails>;

const setup = v.strictObject({
  name: line(80),
  timeZone: zoneSchema,
  scheduleTimeZone: zoneSchema,
  availability: v.optional(scheduleSchema.entries.availability.wrapped),
});
const input = v.strictObject({
  username: v.optional(slugSchema),
  completedOnboarding: v.optional(v.literal(true)),
  setup: v.optional(setup),
});
export function onboarding(s: CalendarState, req: Call) {
  if (req.method === "GET") return summary(s);
  if (req.method !== "PATCH") return unknown();
  const { username, completedOnboarding, setup } = parse(input, req.body);
  if (!username && !completedOnboarding) invalid("Set a username or mark setup complete.");
  if (username && s.teams.some((team) => team.slug === username))
    conflict("This public address belongs to a team.");
  if (setup) {
    if (!completedOnboarding) invalid("Finish setup to save these details.");
    const expected = req.headers.get("if-match")?.replace(/^"|"$/g, "");
    if (!expected || expected !== setupDetails(s).version)
      fail(412, "outdated", "Your profile or working hours have changed. Reload to review them.");
    const schedule = scheduleFor(s, null);
    if (setup.availability || schedule.timeZone !== setup.scheduleTimeZone) {
      const changed = {
        ...schedule,
        availability: setup.availability ?? schedule.availability,
        timeZone: setup.scheduleTimeZone,
        version: (schedule.version ?? 1) + 1,
      };
      validateSchedule(changed);
      Object.assign(schedule, changed);
    }
  }
  s.profile = parse(profileSchema, {
    ...s.profile,
    ...(username ? { username } : {}),
    ...(setup ? { timeZone: setup.timeZone, name: setup.name } : {}),
  });
  if (completedOnboarding) s.onboarding = [{ id: "owner" }];
  return summary(s);
}
