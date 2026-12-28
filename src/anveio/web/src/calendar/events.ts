import { pageAppearance, visibleLayouts } from "./appearance";
import { normalizeWindow } from "./bookingWindow";
import { applyDescription } from "./description";
import { locationSummary, publicPlaces, placesIssue } from "./meetingPlaces";
import { validateDefaults, publicDefaults } from "./defaultQuestions";
import { normalizePolicies } from "./changePolicy";
import { deadline } from "./deadline";
import { changeLog, validateCalendarSettings } from "./inviteText";
import { validateQuestions, publicQuestions } from "./questions";
import { checkDestinations } from "./routedHost";
import type { Booking, CalendarState, EventType, Listing, PrivateLink } from "./model";
import { teamFor, allHosts } from "./teamModel";
import { active, eventSchema, slugify, linkOwner, visibleLocation, fixedMoveLength } from "./model";
import { dateIn, iso } from "./time";
import {
  assertOpen,
  bounds,
  candidates,
  exposeSlot,
  scheduleFor,
  zoneFor,
  checkDuration,
} from "./availability";
import { conflict, fail, invalid, parse, requireValue } from "./errors";

// The candidate generator visits only the dates present in an explicit
// selection. Share one evaluation across all offered instants, including
// different years, DST folds and restricted aliases on a regular link.
export function selectedTimes(
  s: CalendarState,
  e: EventType,
  now: number,
  times: string[],
  editing?: string,
) {
  if (!times.length) return [];
  const zone = zoneFor(s, e);
  const days = times.map((t) => dateIn(t, zone)).sort();
  return candidates(s, e, now, days[0]!, days.at(-1)!, e.lengthInMinutes, { booking: editing });
}
export function configure(
  s: CalendarState,
  raw: unknown,
  now: number,
  previous?: EventType,
): EventType {
  const data = parse(eventSchema, normalizePolicies(raw));
  if (data.options || data.teamId || data.mode !== "personal") delete data.inheritLayouts;
  else if (!previous && data.inheritLayouts === undefined)
    data.inheritLayouts = !(raw && typeof raw === "object" && Object.hasOwn(raw, "layouts"));
  normalizeWindow(data);
  applyDescription(data);
  validateCalendarSettings(s, data);
  const issue = placesIssue(data);
  if (issue) invalid(issue);
  if (data.locations?.length && (data.seats || data.mode !== "personal"))
    invalid("Location choices need a personal meeting without group seats.");
  const id = previous?.id ?? crypto.randomUUID();
  const slug = data.options ? id : (data.slug ?? slugify(data.title));
  if (!slug) invalid("Add a URL for this link.");
  if (
    s.events.some(
      (e) => e.id !== id && (e.teamId ?? null) === (data.teamId ?? null) && e.slug === slug,
    )
  )
    conflict("This URL is already in use.");
  if (previous && Boolean(data.options) !== Boolean(previous.options))
    invalid("The type of link cannot change.");
  if (previous?.consumed) conflict("This one-off invite has already been used.");
  if (
    data.expiresAt &&
    Date.parse(data.expiresAt) <= now &&
    (data.enabled || previous?.expiresAt !== data.expiresAt)
  )
    invalid("Choose a future expiration time.");
  if (data.from && data.to && data.from > data.to) invalid("The last date must follow the first.");
  if (data.scheduleId) scheduleFor(s, data.scheduleId);
  const team = data.teamId
    ? requireValue(teamFor(s, data), "Choose a team in this workspace.")
    : undefined;
  if (team && s.sequences.some((seq) => seq.teamId === team.id && seq.slug === slug))
    conflict("This team address belongs to a meeting sequence.");
  if (previous?.teamId && previous.teamId !== data.teamId)
    conflict("A team link cannot move to a different team.");
  if (team && (data.options || data.mode === "personal"))
    invalid("Team links use round robin or collective scheduling.");
  if (data.mode !== "roundRobin" && data.fixedHostIds.length)
    invalid("Only a round-robin link can include fixed hosts.");
  if (data.assignAllTeamMembers) {
    if (!team) invalid("Choose a team for automatic assignment.");
    data.hostIds = team.hostIds.filter((id) => !data.fixedHostIds.includes(id));
    data.hostSettings = data.hostSettings.filter((h) => data.fixedHostIds.includes(h.id));
  }
  const ids = allHosts(data);
  if (data.mode !== "personal") {
    if (
      !data.hostIds.length ||
      ids.length < (team ? 1 : 2) ||
      new Set(ids).size !== ids.length ||
      ids.some((h) => !s.hosts.some((row) => row.id === h) || (team && !team.hostIds.includes(h)))
    )
      invalid(
        team
          ? "Select distinct team members with at least one host to assign."
          : "Choose at least two different hosts.",
      );
  } else if (ids.length) invalid("Choose a team meeting type for multiple hosts.");
  if (
    new Set(data.hostSettings.map((h) => h.id)).size !== data.hostSettings.length ||
    data.hostSettings.some((h) => !ids.includes(h.id))
  )
    invalid("Host settings must match assigned hosts.");
  for (const rule of data.hostSettings) if (rule.scheduleId) scheduleFor(s, rule.scheduleId);
  if (data.mode !== "roundRobin" && s.bookingPools.some((p) => p.eventTypeIds.includes(id)))
    conflict("Remove the link from the round-robin pool first.");
  if (data.seats) {
    if (data.recurrence) invalid("Seat bookings cannot repeat.");
    data.allowGuests = false;
  }
  if (previous && (data.seats || previous.seats)) {
    const sizes = new Map<string, number>();
    for (const b of s.bookings) {
      if (b.eventTypeId !== id || !active(b) || b.end <= iso(now)) continue;
      if (
        !data.seats ||
        !previous.seats ||
        !!data.confirmationPolicy !== !!previous.confirmationPolicy
      )
        conflict(
          "Keep the current seat and approval settings while the link has upcoming bookings.",
        );
      const n = (sizes.get(b.start) ?? 0) + 1;
      if (n > data.seats.seatsPerTimeSlot)
        conflict("There are already more seats booked at this time.");
      sizes.set(b.start, n);
    }
  }
  if (data.bookingProposalCount && (data.options || data.seats || data.recurrence))
    invalid("Use proposals on a reusable link without seats or repeats.");
  if (data.holdOptions && (!data.options || data.mode !== "personal"))
    invalid("Only a personal one-off invite can hold options.");
  if (data.options) {
    if (data.options.length !== new Set(data.options).size) invalid("Choose different times.");
    if (
      data.options.some(
        (t) =>
          (Date.parse(t) <= now + data.minimumBookingNotice * 60000 &&
            (data.enabled || !previous?.options?.includes(t))) ||
          !t.endsWith(":00.000Z"),
      )
    )
      invalid("Choose future times on whole minutes.");
    if (
      data.recurrence ||
      data.seats ||
      data.lengthInMinutesOptions.length ||
      data.showOptimizedSlots ||
      data.onlyShowFirstAvailableSlot
    )
      invalid("A one-off invite is for one meeting with a fixed length.");
    data.hidden = true;
    data.options.sort();
  }
  if (new Set(data.layouts).size !== data.layouts.length) invalid("Choose distinct layouts.");
  validateQuestions(data.bookingFields, true);
  validateDefaults(data);
  const e: EventType = {
    ...data,
    id,
    slug,
    createdAt: previous?.createdAt ?? iso(now),
    version: (previous?.version ?? 0) + 1,
    consumed: false,
  };
  if (e.enabled && e.options && selectedTimes(s, e, now, e.options).length !== e.options.length)
    conflict("A proposed time conflicts with a booking or blocked time.");
  if (previous) {
    checkDestinations(s, e);
    s.events[s.events.indexOf(previous)] = e;
    s.reservations = s.reservations.filter((r) => r.eventTypeId !== id);
  } else s.events.push(e);
  const changes = (Object.keys(data) as (keyof typeof data)[]).filter(
    (k) => !previous || JSON.stringify(previous[k]) !== JSON.stringify(e[k]),
  );
  changeLog(s, e, now, previous ? "updated" : "created", changes);
  return e;
}
export function draft(e: EventType) {
  const { id: _id, createdAt: _createdAt, version: _version, consumed: _consumed, ...editable } = e;
  return editable;
}
export function selectTimes(e: EventType, selection?: PrivateLink["timeOptions"]): EventType {
  if (!selection) return e;
  if (
    e.recurrence ||
    e.options ||
    (selection.lengthInMinutes !== e.lengthInMinutes &&
      !e.lengthInMinutesOptions.includes(selection.lengthInMinutes))
  )
    fail(
      410,
      "closed",
      "This duration is no longer available. Ask the organizer for a new invitation.",
    );
  return {
    ...e,
    selection,
    lengthInMinutes: selection.lengthInMinutes,
    lengthInMinutesOptions: [],
  };
}

// A receipt can use replacement times without reopening or mutating the
// single-use invitation. Respect a private link's schedule for guests.
export function eventForMove(e: EventType, b: Booking, owner = false): EventType {
  if (e.options && b.replacementOptions) return { ...e, options: b.replacementOptions };
  if (!owner && b.timeOptions) return selectTimes(e, b.timeOptions);
  if (fixedMoveLength(b)) {
    checkDuration(e, b.lengthInMinutes);
    return { ...e, lengthInMinutes: b.lengthInMinutes, lengthInMinutesOptions: [] };
  }
  return e;
}

export function eventBy(
  s: CalendarState,
  ref: {
    eventTypeId?: string | undefined;
    eventTypeSlug?: string | undefined;
    username?: string | undefined;
    privateLinkId?: string | undefined;
  },
  now: number,
  editing = false,
) {
  const link = ref.privateLinkId
    ? requireValue(s.links.find((l) => l.id === ref.privateLinkId))
    : undefined;
  const id = link?.eventTypeId ?? ref.eventTypeId;
  const e = requireValue(
    s.events.find((x) =>
      id
        ? x.id === id
        : !x.options && x.slug === ref.eventTypeSlug && linkOwner(x, s) === ref.username,
    ),
    "This booking link doesn’t exist.",
  );
  if (
    (ref.eventTypeId && ref.eventTypeId !== e.id) ||
    (ref.eventTypeSlug && ref.eventTypeSlug !== e.slug) ||
    (ref.username && ref.username !== linkOwner(e, s))
  )
    invalid("The requested link does not match this meeting.");
  assertOpen(e, link, now, editing);
  if (
    !editing &&
    link?.timeOptions &&
    link.timeOptions.starts.every((t) => Date.parse(t) <= now + e.minimumBookingNotice * 60000)
  )
    fail(410, "expired", "All proposed times have passed.");
  return { e: selectTimes(e, link?.timeOptions), link };
}
export function listing(
  s: CalendarState,
  e: EventType,
  now: number,
  link?: PrivateLink,
  editing?: string,
): Listing {
  const timeZone = zoneFor(s, e);
  const locationOptions = editing ? [] : publicPlaces(e);
  const allowed = e.options ?? e.selection?.starts;
  const options = allowed ? selectedTimes(s, e, now, allowed, editing).map(exposeSlot) : undefined;
  const {
    title,
    slug,
    id,
    description,
    lengthInMinutes,
    lengthInMinutesOptions,
    bookingFields,
    allowGuests,
    confirmationPolicy,
    mode,
    hideLocation,
    recurrence,
    disableCancelling,
    disableRescheduling,
    lockTimeZoneToggleOnBookingPage,
    version,
  } = e;
  return {
    title,
    slug,
    id,
    description,
    ...(e.descriptionBlocks ? { descriptionBlocks: e.descriptionBlocks } : {}),
    lengthInMinutes,
    lengthInMinutesOptions,
    bookingFields: publicQuestions(bookingFields),
    systemFields: publicDefaults(e),
    allowGuests,
    confirmationPolicy,
    mode,
    hideLocation,
    recurrence,
    disableCancelling,
    disableRescheduling,
    lockTimeZoneToggleOnBookingPage,
    version,
    bookingProposalCount: editing
      ? null
      : e.bookingProposalCount && allowed
        ? Math.min(e.bookingProposalCount, allowed.length)
        : (e.bookingProposalCount ?? null),
    location: locationOptions.length
      ? locationSummary(locationOptions)
      : visibleLocation(e.location, hideLocation),
    ...(locationOptions.length ? { locationOptions } : {}),
    organizerName: e.organizerName ?? teamFor(s, e)?.name ?? s.profile.name,
    ...(!e.teamId && (!e.organizerName || e.organizerName === s.profile.name) && s.profile.avatarUrl
      ? { avatarUrl: s.profile.avatarUrl }
      : {}),
    username: linkOwner(e, s),
    layouts: visibleLayouts(e, s.profile),
    weekStart: e.weekStart ?? teamFor(s, e)?.weekStart ?? s.profile.weekStart,
    ...(e.teamId ? { theme: teamFor(s, e)?.theme ?? s.profile.theme } : pageAppearance(s.profile)),
    timeZone,
    ...(e.seats ? { seated: true, shareSeatNames: e.seats.showAttendeeInfo } : {}),
    oneOff: !!allowed,
    bookBy: editing ? null : deadline({ ...e, options: allowed }, link),
    ...(link ? { privateLinkId: link.id } : {}),
    ...(options ? { options } : {}),
    ...bounds(s, e, now),
  };
}
