import { rollingDays, weekday, windowBounds } from "./bookingWindow";
import {
  canBypass,
  type CheckResult,
  type InviteCheck,
  type HostCheck,
  type HostOverride,
  type Restriction,
} from "./restrictions";
import {
  active,
  heldWindows,
  type Booking,
  type CalendarState,
  type EventType,
  type Limits,
  type PrivateLink,
  type Schedule,
  type Slot,
} from "./model";
import {
  dateIn,
  dayAt,
  dayIndex,
  weekOffset,
  endOf,
  hm,
  instants,
  iso,
  MINUTE,
  minutes,
  wall,
  weekdays,
} from "./time";
import { teamFor, allHosts, effectiveCap, toCounts } from "./teamModel";
import {
  calendarCoverage,
  conflictsFor,
  intersects,
  externalCalendar,
  coalesce,
} from "./calendarModel";
import {
  tripForDay,
  workingDays,
  workingZoneAt,
  workingSchedule,
  type WorkingSchedule,
} from "./travel";
import { absenceMatches } from "./away";
import { optimizedGrid } from "./optimizedSlots";
import { offeredTimes } from "./optionHolds";
import { eventConflict } from "./gatherings";
import { conflict, fail, invalid, requireValue } from "./errors";

export function scheduleFor(state: CalendarState, id: string | null) {
  return requireValue(
    state.schedules.find((s) => (id ? s.id === id : s.isDefault)),
    "Select an existing schedule.",
  );
}
export function validateSchedule(schedule: Schedule) {
  const days = new Map<string, { startTime: string; endTime: string }[]>();
  for (const item of [...schedule.availability, ...schedule.overrides]) {
    const off = "date" in item && item.startTime === "00:00" && item.endTime === "00:00";
    if (!off && item.startTime >= item.endTime) invalid("Hours must end after they start.");
    for (const key of "date" in item ? [item.date] : item.days) {
      const windows = days.get(key) ?? [];
      if (
        windows.some(
          (w) =>
            off ||
            w.startTime === w.endTime ||
            (w.startTime < item.endTime && item.startTime < w.endTime),
        )
      )
        invalid("Hours cannot overlap on " + key + ".");
      windows.push(item);
      days.set(key, windows);
    }
  }
}
export function zoneFor(state: CalendarState, e: EventType) {
  return e.timeZone ?? teamFor(state, e)?.timeZone ?? scheduleFor(state, e.scheduleId).timeZone;
}
export function bounds(s: CalendarState, e: EventType, now: number) {
  const current = dateIn(now, zoneFor(s, e));
  return windowBounds(e, current);
}
export function assertOpen(
  e: EventType,
  link: PrivateLink | undefined,
  now: number,
  editing = false,
) {
  if (!e.enabled) fail(410, "closed", "This link is paused.");
  if (editing) return;
  if (e.consumed) fail(410, "used", "This invitation has already been accepted.");
  if (
    (e.expiresAt && Date.parse(e.expiresAt) <= now) ||
    (link?.expiresAt && Date.parse(link.expiresAt) <= now)
  )
    fail(410, "expired", "This link has expired.");
  if (link && link.maxUsageCount !== -1 && link.uses >= link.maxUsageCount)
    fail(410, "used", "This link has reached its booking limit.");
  if (e.options && e.options.every((t) => Date.parse(t) <= now + e.minimumBookingNotice * MINUTE))
    fail(410, "expired", "All proposed times have passed.");
}
export type PlannedTime = Pick<
  Booking,
  | "uid"
  | "sessionUid"
  | "teamId"
  | "eventTypeId"
  | "hostIds"
  | "start"
  | "end"
  | "before"
  | "after"
  | "lengthInMinutes"
>;
export function periods(date: string, weekStart: string) {
  return {
    day: date,
    week: dayAt(date, -weekOffset(date, weekStart)),
    month: date.slice(0, 7),
    year: date.slice(0, 4),
  };
}
export function distinctMeetings<T extends Pick<PlannedTime, "sessionUid" | "uid">>(bookings: T[]) {
  return [...new Map(bookings.map((b) => [b.sessionUid ?? b.uid, b])).values()];
}
export function periodCounts(
  rows: PlannedTime[],
  date: string,
  zone: string,
  weekStart: string,
  keys: (keyof Limits)[],
  duration = false,
) {
  const target = periods(date, weekStart);
  const counts = { day: 0, week: 0, month: 0, year: 0 };
  for (const b of rows) {
    const group = periods(dateIn(b.start, zone), weekStart);
    for (const key of keys)
      if (group[key] === target[key]) counts[key] += duration ? b.lengthInMinutes : 1;
  }
  return counts;
}
// Index only configured periods, once per evaluation. A full-year
// availability page and a single claim use the same local calendar days.
// Day/week/month/year are separate keys, as are counts and minutes.
function limitCheck(
  rows: PlannedTime[],
  zone: string,
  startOfWeek: string,
  limits: Limits | undefined,
  length = 0,
) {
  if (!limits) return undefined;
  const indexes = (Object.keys(limits) as (keyof Limits)[])
    .filter((k) => limits[k])
    .map((key) => ({
      key,
      cap: limits[key],
      used: new Map<string, number>(),
    }));
  if (!indexes.length) return undefined;
  for (const row of rows) {
    const group = periods(dateIn(row.start, zone), startOfWeek);
    for (const { key, used } of indexes) {
      const id = group[key];
      used.set(id, (used.get(id) ?? 0) + (length ? row.lengthInMinutes : 1));
    }
  }
  return (date: string) => {
    const target = periods(date, startOfWeek);
    return indexes.every(
      ({ key, cap, used }) => (used.get(target[key]) ?? 0) + (length || 1) <= cap,
    );
  };
}
function windows(s: Schedule, day: string) {
  const overrides = s.overrides.filter((x) => x.date === day);
  if (overrides.length) return overrides;
  return s.availability.filter((x) => x.days.includes(weekdays[dayIndex(day)]!));
}
export function scheduleState(
  s: WorkingSchedule,
  start: number,
  end: number,
  offset: number,
  interval: number,
): Restriction | undefined {
  const zone = workingZoneAt(s, start, end);
  if (!zone) return "HOURS";
  const first = wall(start, zone),
    last = wall(end - MINUTE, zone);
  const reason = s.overrides.some((o) => o.date === first.date) ? "DATE_OVERRIDE" : "HOURS";
  if (first.date !== last.date) return reason;
  const window = windows(s, first.date).find(
    (w) => w.startTime <= first.time && first.time < w.endTime,
  );
  if (!window || last.time < window.startTime || last.time >= window.endTime) return reason;
  // Across a fall-back transition, the endpoints can be inside a window
  // while the repeated hour in the middle falls outside it.
  if (minutes(last.time) - minutes(first.time) + 1 < (end - start) / MINUTE) {
    for (let t = start + MINUTE; t < end - MINUTE; t += MINUTE) {
      const current = wall(t, zone);
      if (
        current.date !== first.date ||
        current.time < window.startTime ||
        current.time >= window.endTime
      )
        return reason;
    }
  }
  const elapsed = minutes(first.time) - minutes(window.startTime) - offset;
  if (elapsed < 0 || elapsed % interval !== 0 || start % MINUTE !== 0) return "INTERVAL";
  return undefined;
}
export function checkDuration(e: EventType, length: number) {
  if (length !== e.lengthInMinutes && !e.lengthInMinutesOptions.includes(length))
    invalid("Choose an offered duration.");
}
export interface Candidate extends Slot {
  overrideReasons?: Restriction[];
  hostIds: string[];
}
export type Exclusions = {
  prior?: PlannedTime[];
  accept?: (slot: Candidate) => boolean;
  booking?: string | undefined;
  reservation?: string | undefined;
  pinStart?: boolean;
  resolvedHorizon?: string;
  repeat?: boolean;
  override?: HostOverride | undefined;
  display?: {
    zone: string;
    daily: boolean;
    from: string;
    to: string;
    start: number;
    end: number;
    omit?: string | undefined;
  };
};
function eligibleHosts(s: CalendarState, e: EventType) {
  return e.mode === "personal"
    ? [
        {
          id: "owner",
          name: s.profile.name,
          weight: 1,
          priority: 0,
          schedule: workingSchedule(s, scheduleFor(s, e.scheduleId)),
        },
      ]
    : allHosts(e).map((id) => {
        const host = requireValue(s.hosts.find((h) => h.id === id));
        const cfg = e.hostSettings?.find((item) => item.id === id);
        return {
          ...host,
          priority: cfg?.priority ?? host.priority,
          weight: e.isRRWeightsEnabled === false ? 1 : (cfg?.weight ?? host.weight),
          schedule: scheduleFor(s, e.scheduleId ?? cfg?.scheduleId ?? host.scheduleId),
        };
      });
}
// Count dates with at least one bookable start for this duration. Start at
// today even when the caller asks for a later month, a single instant, or
// only the subset of times in a private link. Never count by the browser's
// zone or a display filter. Use the same grid and exclusions as a real claim.
function effectiveHorizon(
  s: CalendarState,
  e: EventType,
  now: number,
  length: number,
  skip: Exclusions,
  zone: string,
  firstDay: string,
  horizon: string,
) {
  const w = e.bookingWindow;
  if (skip.repeat) return e.to ?? "2099-12-31";
  if (w?.disabled) return "2099-12-31";
  if (!w || w.type === "range" || !w.rolling) return horizon;
  if (skip.resolvedHorizon) return skip.resolvedHorizon;
  if (skip.reservation && skip.pinStart) return horizon;
  const regular = {
    ...e,
    selection: undefined,
    bookingWindow: null,
    from: null,
    to: null,
    windowDays: rollingDays,
  };
  const available = candidates(s, regular, now, firstDay, horizon, length, {
    booking: skip.booking,
    reservation: skip.reservation,
    ...(skip.prior ? { prior: skip.prior } : {}),
    display: { zone, daily: true, from: firstDay, to: horizon, start: -Infinity, end: Infinity },
  });
  let left = w.value;
  for (const slot of available) {
    const day = dateIn(slot.start, zone);
    if (w.type === "businessDays" && !weekday(day)) continue;
    if (--left === 0) return day;
  }
  return horizon;
}

// Create one evaluator per request. Listing, hold, booking, troubleshooting,
// rescheduling and host reassignment all use this decision.
function picker(s: CalendarState, e: EventType, now: number, length: number, skip: Exclusions) {
  checkDuration(e, length);
  const hosts = eligibleHosts(s, e);
  const zone = zoneFor(s, e);
  const bookings: PlannedTime[] = s.bookings.filter((b) => active(b) && b.uid !== skip.booking);
  if (skip.prior) bookings.push(...skip.prior);
  const reservations = heldWindows(s.reservations).filter(
    (r) => r.uid !== skip.reservation && Date.parse(r.expiresAt) > now,
  );
  // A seated meeting consumes a single unit of meeting duration and host
  // capacity. Keep all the individual seats in occupied for the slot cap.
  const sessions = distinctMeetings(bookings);
  const same = sessions.filter((b) => b.eventTypeId === e.id);
  const protectedOptions = offeredTimes(s, now, e.id);
  const occupied = [...bookings, ...reservations].map((b) => ({
    id: b.uid,
    hostIds: b.hostIds,
    eventTypeId: b.eventTypeId,
    held: "expiresAt" in b,
    start: Date.parse(b.start),
    end: Date.parse(b.end),
    pre: Date.parse(b.start) - b.before * MINUTE,
    post: Date.parse(b.end) + b.after * MINUTE,
  }));
  const options = e.options && new Set(e.options);
  const provider = e.mode === "personal" ? externalCalendar.get(s) : undefined;
  const scheduleIds = [...new Set(hosts.map((h) => h.schedule.id))];
  const availableThrough = new Map(scheduleIds.map((id) => [id, calendarCoverage(s, id)] as const));
  const calendarConflicts = new Map(
    scheduleIds.map((id) => {
      const rows = conflictsFor(s, id);
      return [id, provider ? coalesce([...rows, ...provider.intervals]) : rows] as const;
    }),
  );
  const blocked = s.busy.map((b) => ({
    scheduleId: b.scheduleId,
    start: Date.parse(b.start),
    end: Date.parse(b.end),
  }));
  const capacity = e.seats?.seatsPerTimeSlot ?? 1;
  const team = teamFor(s, e);
  const pool = team
    ? s.bookingPools.find((p) => p.teamId === team.id && p.eventTypeIds.includes(e.id))
    : undefined;
  const mandatory = new Set(e.fixedHostIds ?? []);
  const weekStart = team?.weekStart ?? s.profile.weekStart;
  // Cache a decision per local day, never one full booking scan per candidate.
  function capCheck(
    rows: PlannedTime[],
    timezone: string,
    cap: Limits | undefined,
    startOfWeek = weekStart,
  ) {
    const allows = limitCheck(rows, timezone, startOfWeek, cap);
    if (!allows) return undefined;
    const checked = new Map<string, boolean>();
    return (t: number) => {
      const day = dateIn(t, timezone);
      if (!checked.has(day)) checked.set(day, allows(day));
      return checked.get(day)!;
    };
  }
  const teamAllowed = team
    ? capCheck(
        sessions.filter((b) => b.teamId === team.id),
        team.timeZone,
        team.bookingLimits,
      )
    : undefined;
  const memberChecks = new Map(
    hosts
      .filter((h) => h.id !== "owner")
      .map((h) => {
        const person = s.hosts.find((x) => x.id === h.id)!;
        const rows = sessions.filter((b) => b.hostIds.includes(h.id));
        // A per-link schedule changes when this person is available. It
        // must not move their global limits into a different zone or week.
        const global = capCheck(
          rows,
          scheduleFor(s, person.scheduleId).timeZone,
          person.bookingLimitsCount,
          s.profile.weekStart,
        );
        const quota =
          pool && !mandatory.has(h.id)
            ? capCheck(
                rows.filter(
                  (b) =>
                    b.hostIds[0] === h.id &&
                    (pool.mode === "SHARED"
                      ? pool.eventTypeIds.includes(b.eventTypeId)
                      : b.eventTypeId === e.id),
                ),
                team!.timeZone,
                toCounts(effectiveCap(pool, h.id, person.bookingLimitsCount)),
              )
            : undefined;
        const absences = s.hostAbsences.filter((a) => a.hostId === h.id);
        return [h.id, { global, quota, absences }] as const;
      }),
  );
  const ownerAllowed =
    e.mode === "personal" && Object.values(s.profile.bookingLimitsCount).some(Boolean)
      ? capCheck(
          sessions.filter((b) => b.hostIds.includes("owner")),
          s.profile.timeZone,
          s.profile.bookingLimitsCount,
          s.profile.weekStart,
        )
      : undefined;
  const week = e.weekStart ?? weekStart;
  const countAllowed = limitCheck(same, zone, week, e.bookingLimitsCount);
  const durationAllowed = limitCheck(same, zone, week, e.bookingLimitsDuration, length);
  const dayLimits = new Map<string, Restriction[]>();
  const { firstDay, lastDay: horizon } = bounds(s, e, now);
  const lastDay = effectiveHorizon(s, e, now, length, skip, zone, firstDay, horizon);
  const load = (id: string) =>
    sessions.filter((b) => b.eventTypeId === e.id && b.hostIds.includes(id)).length +
    reservations.filter((b) => b.eventTypeId === e.id && b.hostIds.includes(id)).length;
  const ranked = hosts
    .map((h) => ({ ...h, load: load(h.id) / h.weight }))
    .sort(
      (a, b) =>
        Number(mandatory.has(b.id)) - Number(mandatory.has(a.id)) ||
        b.priority - a.priority ||
        a.load - b.load,
    );
  function limits(day: string) {
    const known = dayLimits.get(day);
    if (known) return known;
    const codes: Restriction[] = [];
    if (countAllowed && !countAllowed(day)) codes.push("LINK_LIMIT");
    if (durationAllowed && !durationAllowed(day)) codes.push("DURATION_LIMIT");
    dayLimits.set(day, codes);
    return codes;
  }
  // An optimized grid can add starts (e.g. after a block ends at :07).
  // A first-only grid can hide otherwise valid starts. Show the exact same
  // open times as a guest even while the owner can see more options.
  const compareGuestGrid =
    skip.override &&
    e.mode === "personal" &&
    !e.options &&
    (e.onlyShowFirstAvailableSlot || e.showOptimizedSlots);
  const regular = new Map<string, Set<number>>();
  function regularStarts(day: string) {
    if (!compareGuestGrid) return;
    const known = regular.get(day);
    if (known) return known;
    const rows = candidates(s, e, now, day, day, length, {
      resolvedHorizon: lastDay,
      booking: skip.booking,
      reservation: skip.reservation,
      ...(skip.prior ? { prior: skip.prior } : {}),
    });
    const starts = new Set(rows.map((row) => Date.parse(row.start)));
    regular.set(day, starts);
    return starts;
  }
  function decide(t: number, details?: HostCheck[]): Candidate | undefined {
    const start = iso(t),
      finish = t + length * MINUTE,
      end = iso(finish);
    const day = dateIn(t, zone);
    const pre = t - e.beforeEventBuffer * MINUTE,
      post = finish + e.afterEventBuffer * MINUTE;
    const shared = e.seats
      ? occupied.filter((b) => b.eventTypeId === e.id && b.start === t && b.end === finish)
      : [];
    const joining = shared.some((b) => !b.held);
    const reasons = joining ? [] : limits(day).slice();
    if (t <= now) reasons.push("PAST");
    else if (t <= now + e.minimumBookingNotice * MINUTE) reasons.push("NOTICE");
    if (options) {
      if (!options.has(start)) reasons.push("NOT_OFFERED");
    } else if (day < firstDay || day > lastDay) reasons.push("WINDOW");
    if (details) {
      if (!e.enabled) reasons.push("DISABLED");
      if (e.consumed && !skip.booking) reasons.push("CONSUMED");
      if (e.expiresAt && e.expiresAt <= iso(now) && !skip.booking) reasons.push("EXPIRED");
    }
    if (!joining && ownerAllowed && !ownerAllowed(t)) reasons.push("HOST_LIMIT");
    if (!joining && teamAllowed && !teamAllowed(t)) reasons.push("TEAM_LIMIT");
    if (shared.length >= capacity) reasons.push("CAPACITY");
    if (reasons.length && !details && !skip.override) return;
    provider?.include(pre, post);
    const fixed: string[] = [];
    const ids: string[] = [],
      bypassed = new Set<Restriction>();
    for (const h of ranked) {
      const codes = new Set<Restriction>(reasons);
      const member = memberChecks.get(h.id);
      if (!joining && member?.global && !member.global(t)) codes.add("MEMBER_LIMIT");
      if (!joining && member?.quota && !member.quota(t)) codes.add("POOL_LIMIT");
      if (member?.absences.some((a) => a.start < end && a.end > start)) codes.add("AWAY");
      if (eventConflict(s, pre, post, h.id)) codes.add("EVENT");
      if (h.id === "owner" && protectedOptions.some((x) => x.pre < post && x.post > pre))
        codes.add("PROPOSAL");
      if (!e.options) {
        const interval = e.showOptimizedSlots && !skip.override ? 1 : (e.slotInterval ?? length);
        const grid = scheduleState(h.schedule, t, finish, e.offsetStart, interval);
        if (grid) codes.add(grid);
      }
      if (s.away.some((a) => absenceMatches(a, h.schedule, t, finish))) codes.add("AWAY");
      if (
        blocked.some(
          (b) => (!b.scheduleId || b.scheduleId === h.schedule.id) && b.start < post && b.end > pre,
        )
      )
        codes.add("BUSY");
      if (post > availableThrough.get(h.schedule.id)!) codes.add("COVERAGE");
      const intervals = calendarConflicts.get(h.schedule.id)!;
      if (intervals.length && intersects(intervals, iso(pre), iso(post))) codes.add("CALENDAR");
      if (shared.length && !shared[0]!.hostIds.includes(h.id)) codes.add("OTHER_HOST");
      for (const b of occupied) {
        if (b.pre >= post || b.post <= pre || !b.hostIds.includes(h.id) || shared.includes(b))
          continue;
        codes.add(b.held ? "HOLD" : b.start < finish && b.end > t ? "CONFLICT" : "BUFFER");
      }
      const policy = skip.override?.hostId === h.id ? skip.override : undefined;
      if (
        policy &&
        compareGuestGrid &&
        (!codes.size || (codes.size === 1 && codes.has("INTERVAL")))
      ) {
        if (regularStarts(day)?.has(t)) codes.delete("INTERVAL");
        else if (!codes.size) codes.add(e.onlyShowFirstAvailableSlot ? "FIRST_ONLY" : "INTERVAL");
      }
      const overrides = policy ? [...codes].filter((code) => canBypass(code, policy)) : [];
      const available = codes.size === overrides.length;
      if (details)
        details.push({
          id: h.id,
          name: h.name,
          restrictions: [...codes],
          available,
          bypassed: overrides,
        });
      if (available && (e.mode !== "roundRobin" || !ids.length)) {
        if (mandatory.has(h.id)) fixed.push(h.id);
        else ids.push(h.id);
        for (const code of overrides) bypassed.add(code);
      }
      if (!details && e.mode === "roundRobin" && ids.length) break;
      if (!details && (e.mode === "collective" || mandatory.has(h.id)) && !available) return;
    }
    if (
      !ids.length ||
      fixed.length !== mandatory.size ||
      (e.mode === "collective" && ids.length < hosts.length)
    )
      return;
    return {
      start,
      end,
      hostIds: [...ids, ...fixed],
      ...(skip.override ? { overrideReasons: [...bypassed] } : {}),
      ...(e.seats?.showAvailabilityCount
        ? { seatsRemaining: capacity - shared.length }
        : e.seats && shared.length / capacity >= 0.5
          ? {
              seatNotice:
                shared.length / capacity >= 0.83 ? ("almost-full" as const) : ("filling" as const),
            }
          : {}),
    };
  }
  const optimized =
    e.showOptimizedSlots && !e.options && !skip.override
      ? optimizedGrid({
          s,
          e,
          now,
          zone,
          hosts,
          occupied,
          protectedOptions,
          calendarConflicts,
          windows,
          length,
        })
      : undefined;
  return { decide, hosts, zone, firstDay, lastDay, limits, optimized, regularStarts };
}
// The one-off editor can intentionally offer a time outside weekly hours.
// Keep hours advisory, but use the same decision as a guest claim for every
// actual restriction. Return codes only, never private calendar contents.
export function inspectInvite(
  s: CalendarState,
  e: EventType,
  now: number,
  replacing?: Booking,
): InviteCheck[] {
  if (!e.options || e.mode !== "personal") invalid("Select a personal invitation.");
  const allowed = replacing ? { ...e, options: e.options.filter((t) => t !== replacing.start) } : e;
  const { decide, hosts } = picker(s, allowed, now, e.lengthInMinutes, { booking: replacing?.uid });
  const schedule = hosts[0]!.schedule;
  return e.options.map((start) => {
    const t = Date.parse(start);
    const check: HostCheck[] = [];
    const available = !!decide(t, check);
    return {
      start,
      available,
      withinHours: !scheduleState(schedule, t, t + e.lengthInMinutes * MINUTE, 0, 1),
      restrictions: check[0]!.restrictions,
    };
  });
}

export function candidates(
  s: CalendarState,
  e: EventType,
  now: number,
  from: string,
  to: string,
  length: number,
  skip: Exclusions = {},
): Candidate[] {
  const { decide, hosts, zone, firstDay, lastDay, limits, optimized, regularStarts } = picker(
    s,
    e,
    now,
    length,
    skip,
  );
  const out: Candidate[] = [];
  const unbounded = e.options || skip.override?.allowBookingOutOfBounds;
  const lower = unbounded || from > firstDay ? from : firstDay;
  const upper = unbounded || to < lastDay ? to : lastDay;
  const days: string[] = [];
  const requested = e.options ?? e.selection?.starts;
  const allowed = e.selection && new Set(e.selection.starts.map((t) => Date.parse(t)));
  if (requested) {
    for (const date of new Set(requested.map((t) => dateIn(t, zone))))
      if (date >= lower && date <= upper) days.push(date);
  } else {
    for (let day = lower; day <= upper; day = dayAt(day, 1)) days.push(day);
  }
  const seen = new Set<string>();
  const display = skip.display;
  const firstOnly = e.onlyShowFirstAvailableSlot && !skip.override;
  const schedules = new Set<WorkingSchedule>(hosts.map((h) => h.schedule));
  const interval = e.slotInterval ?? length;
  for (const day of days) {
    if (!e.seats && limits(day).length && !skip.override?.skipBookingLimits) continue;
    const grid = optimized && !e.selection ? optimized(day) : new Set<number>();
    if (e.options || (e.selection && optimized)) {
      for (const start of requested!) if (dateIn(start, zone) === day) grid.add(Date.parse(start));
    } else if (!optimized) {
      // Generate each host's grid in their own zone. Filter by the link's
      // day to handle hosts on opposite sides of the date line.
      for (const schedule of schedules) {
        for (const local of workingDays(schedule, day, zone)) {
          const targetZone = tripForDay(schedule, local)?.timeZone ?? schedule.timeZone;
          for (const w of windows(schedule, local)) {
            for (
              let m = minutes(w.startTime) + e.offsetStart;
              m < minutes(w.endTime);
              m += interval
            ) {
              for (const candidate of instants(local, hm(m), targetZone))
                if (targetZone === zone ? local === day : dateIn(candidate, zone) === day)
                  grid.add(candidate);
            }
          }
        }
      }
      if (skip.override) {
        for (const t of regularStarts(day) ?? []) grid.add(t);
        for (let m = e.offsetStart % interval; m < 1440; m += interval) {
          for (const t of instants(day, hm(m), zone)) grid.add(t);
        }
      }
    }
    for (const start of [...grid].sort((a, b) => a - b)) {
      const localDay = display ? dateIn(start, display.zone) : "";
      const excluded =
        (allowed && !allowed.has(start)) ||
        (display &&
          (start < display.start ||
            start >= display.end ||
            localDay < display.from ||
            localDay > display.to ||
            (display.daily && seen.has(localDay)) ||
            (display.omit && start === Date.parse(display.omit))));
      // The first-only policy must be evaluated in the host's day before
      // the visitor's range is applied, including on cross-date-line pages.
      if (excluded && !firstOnly) continue;
      const row = decide(start);
      if (!row) continue;
      if (excluded) break;
      if (skip.accept && !skip.accept(row)) {
        if (firstOnly) break;
        continue;
      }
      out.push(row);
      if (display?.daily) seen.add(localDay);
      if (firstOnly || (display?.daily && display.zone === zone)) break;
      if (out.length > 12500) invalid("Request fewer dates at once.");
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

export function diagnose(
  s: CalendarState,
  e: EventType,
  now: number,
  start: string,
  length: number,
  skip: Exclusions = {},
): CheckResult {
  const hosts: HostCheck[] = [];
  const { decide, zone } = picker(s, e, now, length, skip);
  let candidate = decide(Date.parse(start), hosts);
  if (candidate && (e.onlyShowFirstAvailableSlot || e.showOptimizedSlots) && !skip.override) {
    const day = dateIn(start, zone);
    if (!candidates(s, e, now, day, day, length, skip).some((t) => t.start === start)) {
      candidate = undefined;
      for (const h of hosts)
        if (h.available) {
          h.available = false;
          h.restrictions.push(e.onlyShowFirstAvailableSlot ? "FIRST_ONLY" : "INTERVAL");
        }
    }
  }
  return {
    start,
    end: endOf(start, length),
    available: !!candidate,
    hosts,
    selected: candidate?.hostIds ?? [],
  };
}
export function choose(
  s: CalendarState,
  e: EventType,
  now: number,
  start: string,
  length: number,
  skip: Exclusions = {},
) {
  if (e.selection && !e.selection.starts.includes(start))
    conflict("Choose one of the offered times.");
  if (Date.parse(start) % MINUTE !== 0) invalid("Choose a start on a whole minute.");
  // A still-valid guest hold pins its original optimized start. Another
  // calendar change may shift a free range without overlapping this time.
  if (
    (!e.onlyShowFirstAvailableSlot &&
      (!e.showOptimizedSlots || (skip.reservation && skip.pinStart))) ||
    skip.override
  ) {
    return picker(s, e, now, length, skip).decide(Date.parse(start)) ?? conflict();
  }
  const day = dateIn(start, zoneFor(s, e));
  return (
    candidates(s, e, now, day, day, length, skip).find((slot) => slot.start === start) ?? conflict()
  );
}
export function exposeSlot({ start, end, seatsRemaining, seatNotice }: Candidate): Slot {
  return {
    start,
    end,
    ...(seatNotice ? { seatNotice } : {}),
    ...(seatsRemaining !== undefined ? { seatsRemaining } : {}),
  };
}
