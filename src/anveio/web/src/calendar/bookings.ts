import { pageAppearance } from "./appearance";
import { reviewSeries } from "./seriesReview.server";
import { resolvePlace, changedPlace } from "./meetingPlaces";
import { incomingBooking } from "./activity";
import type { Proposal } from "./proposalModel";
import { freshLink } from "./changePolicy";
import { addGuests, attendance } from "./bookingActions";
import { serviceQuote } from "./discover";
import { checkVersion, type Call } from "./request";
import { eligibleForRoute, routedEntry, bookingRoute } from "./routedHost";
import type { StaffChoice, Restriction } from "./restrictions";
import {
  destination,
  primaryId,
  externalBusy,
  calendarCoverage,
  conflictsFor,
  intersects,
} from "./calendarModel";
import { calendarDescription, calendarTitle, snapshotPolicy } from "./inviteText";
import { sameAttendee, checkDefaults, checkReason } from "./defaultQuestions";
import { checkAnswers } from "./questions";
import { createHash } from "node:crypto";
import * as v from "valibot";
import {
  active,
  personalTags,
  bookSchema,
  awaitingChange,
  canRequestChange,
  movable,
  reasonRequired,
  moveLocked,
  duration,
  optionTimes,
  instant,
  notes,
  reserveSchema,
  type BookInput,
  type Booking,
  type CalendarState,
  type EventType,
  type GuestBooking,
  type Reservation,
} from "./model";
import { choose, zoneFor, scheduleFor } from "./availability";
import { bookingChanged } from "./lifecycle";
import { eventBy, eventForMove, selectedTimes } from "./events";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { instants, iso, MINUTE, nthDate, wall, dateIn } from "./time";

function validateGuests(attendee: string, guests: string[], e: EventType) {
  if (guests.length && (!e.allowGuests || e.seats)) invalid("Guests are disabled for this link.");
  if (new Set([attendee, ...guests]).size !== guests.length + 1)
    invalid("List each attendee only once.");
}
export function reserve(s: CalendarState, { body: raw, now, headers }: Call, owner: boolean) {
  const input = parse(reserveSchema, raw);
  if (input.reservationDuration !== 5 && !owner)
    fail(401, "unauthorized", "Only the organizer can change the five-minute hold.");
  const { e: original, link } = eventBy(s, input, now);
  checkVersion({ headers }, original.version);
  if (original.bookingProposalCount) invalid("Propose times for the organizer to review.");
  const e = eligibleForRoute(original, routedEntry(s, original, input.routingFormResponseId, now));
  const slot = choose(s, e, now, input.slotStart, input.slotDuration ?? e.lengthInMinutes);
  const row: Reservation = {
    reservationDuration: input.reservationDuration,
    routingFormResponseId: input.routingFormResponseId,
    uid: crypto.randomUUID(),
    eventTypeId: e.id,
    privateLinkId: link?.id ?? null,
    start: slot.start,
    end: slot.end,
    hostIds: slot.hostIds,
    before: e.beforeEventBuffer,
    after: e.afterEventBuffer,
    expiresAt: iso(
      Math.min(
        Date.parse(slot.start) - e.minimumBookingNotice * MINUTE,
        now + input.reservationDuration * MINUTE,
        e.expiresAt ? Date.parse(e.expiresAt) : Infinity,
        link?.expiresAt ? Date.parse(link.expiresAt) : Infinity,
      ),
    ),
  };
  if (input.recurrenceCount) row.series = reviewSeries(s, e, row, now, input.recurrenceCount);
  s.reservations.push(row);
  return row;
}
export function record(s: CalendarState, b: Booking, action: string, now: number, reason = "") {
  b.version++;
  b.updatedAt = iso(now);
  b.history.push({ at: b.updatedAt, action, reason });
  bookingChanged(s, b, action, now);
}
function names(s: CalendarState, ids: string[], organizer: string) {
  return ids.map((id) =>
    id === "owner" ? organizer : requireValue(s.hosts.find((h) => h.id === id)).name,
  );
}
// Check inside the same transaction as the save. An earlier selection
// cannot silently override restrictions that appeared in the meantime.
function checkReviewed(staff: StaffChoice | undefined, actual: Restriction[] = []) {
  const expected = staff?.expectedOverrides;
  if (
    expected &&
    (expected.length !== actual.length || actual.some((code) => !expected.includes(code)))
  )
    conflict("The restrictions for this time changed. Choose a time again to review them.");
}
function auditOverride(
  s: CalendarState,
  b: Booking,
  staff: StaffChoice | undefined,
  reasons: Restriction[] | undefined,
  now: number,
) {
  if (!staff?.override) return;
  const i = b.hostIds.indexOf(staff.hostId);
  if (i < 0) conflict("The selected host is no longer eligible.");
  s.availabilityOverrides.push({
    id: crypto.randomUUID(),
    bookingUid: b.uid,
    actorName: s.profile.name,
    hostName: b.hostNames[i]!,
    actingAsAdmin: staff.hostId !== "owner",
    restrictions: reasons ?? [],
    calendarProviders: [],
    createdAt: iso(now),
    state: "applied",
    start: b.start,
  });
}
function seating(s: CalendarState, e: EventType, start: string, end: string, existing?: Booking) {
  if (!e.seats) return {};
  const cohort = s.bookings.find(
    (b) =>
      b.uid !== existing?.uid &&
      b.eventTypeId === e.id &&
      b.start === start &&
      b.end === end &&
      b.sessionUid &&
      active(b),
  );
  return {
    cohort,
    seatUid: existing?.seatUid ?? crypto.randomUUID(),
    sessionUid: cohort?.sessionUid ?? crypto.randomUUID(),
    seatApproval: !!e.confirmationPolicy,
    shareSeatName: existing ? !!existing.shareSeatName : e.seats.showAttendeeInfo,
  };
}
// Submission and acceptance share the same link, route, answer and limit checks.
export function bookingContext(
  s: CalendarState,
  data: BookInput,
  now: number,
  staff?: StaffChoice,
) {
  const { e: original, link } = eventBy(s, data, now);
  const route = routedEntry(s, original, data.routingFormResponseId, now);
  const e = eligibleForRoute(original, route, staff?.hostId);
  const discovery = data.discovery
    ? serviceQuote(s, e.id, data.discovery.listingId, now)
    : undefined;
  if (discovery && (link || discovery.version !== data.discovery?.version))
    conflict("The service has changed. Reload its booking page.");
  checkDefaults(e, data);
  validateGuests(data.attendee.email, data.guests, e);
  checkAnswers(e.bookingFields, data.bookingFieldsResponses);
  const length = data.lengthInMinutes ?? e.lengthInMinutes;
  const count = data.recurrenceCount ?? e.recurrence?.occurrences ?? 1;
  if (count > (e.recurrence?.occurrences ?? 1)) invalid("Too many occurrences.");
  const upcoming = s.bookings.filter(
    (b) =>
      b.eventTypeId === e.id &&
      active(b) &&
      sameAttendee(b.attendee, data.attendee) &&
      b.end > iso(now),
  );
  if (e.bookerActiveBookingsLimit && upcoming.length + count > e.bookerActiveBookingsLimit)
    conflict("You have reached the active booking limit for this link.");
  return { e, link, route, discovery, length, count, upcoming, place: resolvePlace(e, data) };
}

// A new booking and a host reschedule share a 24-hour request namespace.
// An exact retry returns the booking's current state even after its revision
// changed. Reusing the same key for a different action always conflicts.
export function bookingAttempt(
  s: CalendarState,
  key: string | null,
  now: number,
  request: unknown,
) {
  const previous = key !== null && s.requests.find((r) => r.key === key && r.until > iso(now));
  if (key !== null && !/^[A-Za-z0-9._:-]{16,128}$/.test(key))
    invalid("Use a unique idempotency key between 16 and 128 characters.");
  const digest = key ? createHash("sha256").update(JSON.stringify(request)).digest("hex") : "";
  if (previous && previous.digest !== digest)
    conflict("This idempotency key was already used for a different booking.");
  return {
    saved: previous
      ? previous.uids.map((uid) => requireValue(s.bookings.find((b) => b.uid === uid)))
      : undefined,
    remember(rows: Booking[]) {
      if (key)
        s.requests.push({
          key,
          digest,
          uids: rows.map((b) => b.uid),
          until: iso(now + 24 * 60 * MINUTE),
        });
    },
  };
}
export function createBookings(
  s: CalendarState,
  raw: unknown,
  now: number,
  key: string | null,
  {
    staff,
    headers,
    sequenceBooking,
    approval,
    fromGuest = false,
  }: {
    staff?: StaffChoice | undefined;
    headers?: Headers;
    sequenceBooking?: Booking["sequenceBooking"];
    approval?: Proposal;
    fromGuest?: boolean;
  } = {},
) {
  const data = parse(bookSchema, raw);
  const attempt = bookingAttempt(s, key, now, staff ? { data, staff } : data);
  if (attempt.saved) return attempt.saved;
  const { e, link, route, discovery, length, count, upcoming, place } = bookingContext(
    s,
    data,
    now,
    staff,
  );
  if (headers) checkVersion({ headers }, e.version);
  if (staff?.expectedOverrides && count !== 1) invalid("Review one meeting at a time.");
  if (
    e.bookingProposalCount &&
    (!approval ||
      approval.eventTypeId !== e.id ||
      approval.linkVersion !== e.version ||
      !approval.starts.includes(data.start))
  )
    conflict("Submit a proposal for this link. The host must confirm one of the proposed times.");
  const hold = data.reservationUid
    ? s.reservations.find((r) => r.uid === data.reservationUid)
    : undefined;
  if (data.reservationUid) {
    if (
      !hold ||
      hold.expiresAt <= iso(now) ||
      hold.start !== data.start ||
      hold.eventTypeId !== e.id ||
      hold.routingFormResponseId !== data.routingFormResponseId ||
      hold.privateLinkId !== (link?.id ?? null) ||
      Date.parse(hold.end) - Date.parse(hold.start) !== length * MINUTE
    )
      fail(409, "reservation_expired", "This hold has expired or does not match the booking.");
  }
  if (data.recurrenceStarts && !hold?.series)
    invalid("Review the held schedule before supplying dates.");
  if (hold?.series) {
    const review = hold.series;
    if (
      !e.recurrence ||
      review.timeZone !== zoneFor(s, e) ||
      !data.recurrenceStarts ||
      review.meetings.length !== count ||
      data.recurrenceStarts.length !== count ||
      review.meetings.some((m, i) => !m.held || m.start !== data.recurrenceStarts![i])
    )
      fail(409, "review_changed", "Review the current list of meetings before confirming.");
  }
  const result: Booking[] = [];
  const seriesId = count > 1 ? crypto.randomUUID() : null;
  const organizerName =
    e.organizerName ?? s.teams.find((t) => t.id === e.teamId)?.name ?? s.profile.name;
  const timeZone = zoneFor(s, e);
  const local = wall(data.start, timeZone);
  for (let i = 0; i < count; i++) {
    let start = data.recurrenceStarts?.[i] ?? data.start;
    if (i && e.recurrence && !data.recurrenceStarts) {
      const next = instants(
        nthDate(local.date, e.recurrence.frequency, e.recurrence.interval * i),
        local.time,
        timeZone,
      )[0];
      if (!next) conflict("A repeat falls in a time change. Choose a different start.");
      start = iso(next);
    }
    if (upcoming.some((b) => b.start === start)) conflict("You already booked this time.");
    const slot = choose(s, e, now, start, length, {
      override: staff?.override,
      reservation: data.reservationUid,
      pinStart: !!hold && (i === 0 || !!hold.series),
      repeat: i > 0,
    });
    checkReviewed(staff, slot.overrideReasons);
    const calendarPolicy = snapshotPolicy(e, data);
    const { cohort, ...seat } = seating(s, e, start, slot.end);
    const preview = cohort?.calendarPolicy?.pendingLocation ?? place.preview;
    if (preview !== undefined) calendarPolicy.pendingLocation = preview;
    const b: Booking = {
      uid: crypto.randomUUID(),
      receiptId: crypto.randomUUID(),
      eventTypeId: e.id,
      teamId: e.teamId ?? undefined,
      discovery,
      sequenceBooking,
      ...seat,
      title: e.title,
      description: e.description,
      organizerName,
      timeZone,
      location: cohort?.location ?? place.value,
      privateLinkId: link?.id ?? null,
      timeOptions: link?.timeOptions,
      hostIds: slot.hostIds,
      hostNames: names(s, slot.hostIds, organizerName),
      seriesId,
      start,
      end: slot.end,
      before: e.beforeEventBuffer,
      after: e.afterEventBuffer,
      lengthInMinutes: length,
      attendee: data.attendee,
      guests: [...data.guests, ...calendarPolicy.defaultGuests],
      calendarPolicy,
      bookingFieldsResponses: data.bookingFieldsResponses,
      notes: data.notes,
      ...(data.title ? { topic: data.title } : {}),
      metadata: data.metadata,
      status: e.confirmationPolicy && !approval ? "pending" : "accepted",
      absent: false,
      createdAt: iso(now),
      updatedAt: iso(now),
      version: 0,
      history: [],
      privateNote: "",
      tags: [...e.tags],
    };
    auditOverride(s, b, staff, slot.overrideReasons, now);
    record(s, b, b.status, now);
    if (fromGuest) incomingBooking(s, b);
    s.bookings.push(b);
    const calendar = e.destinationCalendar?.externalId ?? destination(s);
    if (calendar !== primaryId) s.calendarAssignments.push({ id: b.uid, sourceId: calendar });
    result.push(b);
  }
  attempt.remember(result);
  if (route) route.bookingUids = result.map((b) => b.uid);
  if (link) {
    link.uses++;
    link.version = (link.version ?? 1) + 1;
  }
  if (e.options) {
    e.consumed = true;
    e.version++;
  }
  s.reservations = s.reservations.filter(
    (r) =>
      r.uid !== data.reservationUid &&
      !(e.options && r.eventTypeId === e.id) &&
      !(
        link &&
        link.maxUsageCount !== -1 &&
        link.uses >= link.maxUsageCount &&
        r.privateLinkId === link.id
      ) &&
      !(route && r.routingFormResponseId === data.routingFormResponseId),
  );
  return result;
}
export function verifyConfirmation(s: CalendarState, b: Booking) {
  if (!b.hostIds.includes("owner")) return;
  // A pending booking holds its own time. Recheck independent sources
  // that may have changed since the request without colliding with itself.
  const e = s.events.find((row) => row.id === b.eventTypeId);
  const schedule = scheduleFor(s, e?.scheduleId ?? null);
  const start = Date.parse(b.start),
    end = Date.parse(b.end);
  const pre = start - b.before * MINUTE,
    post = end + b.after * MINUTE;
  if (post > calendarCoverage(s, schedule.id))
    conflict("Refresh the imported calendar before confirming this meeting.");
  if (externalBusy(s, pre, post) || intersects(conflictsFor(s, schedule.id), iso(pre), iso(post)))
    conflict("A connected calendar is now busy at that time.");
  if (
    s.busy.some(
      (row) =>
        (!row.scheduleId || row.scheduleId === schedule.id) &&
        Date.parse(row.start) < post &&
        Date.parse(row.end) > pre,
    )
  )
    conflict("A blocked time overlaps this meeting. Check Availability before confirming.");
  if (
    s.away.some(
      (row) =>
        (!row.scheduleId || row.scheduleId === schedule.id) &&
        row.start <= dateIn(end - 1, schedule.timeZone) &&
        row.end >= dateIn(start, schedule.timeZone),
    )
  )
    conflict("You are out of office at that time. Check Availability before confirming.");
}
export function guestView(s: CalendarState, b: Booking, now: number): GuestBooking {
  const {
    timeOptions: _timeOptions,
    replacementOptions: _replacementOptions,
    guestProfiles: _guestProfiles,
    calendarPolicy,
    hostAbsent: _hostAbsent,
    absentGuests: _absentGuests,
    privateNote: _privateNote,
    tags: _tags,
    shareSeatName: _shareSeatName,
    seatApproval: _seatApproval,
    metadata: _metadata,
    hostIds: _hostIds,
    teamId: _teamId,
    sequenceBooking: _sequenceBooking,
    privateLinkId: _privateLinkId,
    history: _history,
    before: _before,
    after: _after,
    ...info
  } = b;
  const e = s.events.find((e) => e.id === b.eventTypeId);
  return {
    ...info,
    ...(!b.teamId ? pageAppearance(s.profile) : {}),
    ...(e?.seats?.showAttendeeInfo && b.sessionUid && b.status === "accepted"
      ? {
          otherAttendees: s.bookings
            .filter(
              (o) =>
                o.sessionUid === b.sessionUid &&
                o.uid !== b.uid &&
                o.status === "accepted" &&
                o.shareSeatName,
            )
            .map((o) => o.attendee.name),
        }
      : {}),
    guests: b.guests.filter((g) => !calendarPolicy?.defaultGuests.includes(g)),
    calendarTitle: calendarTitle(b, "guest"),
    description: calendarDescription(s, b, "guest"),
    eventTypeId: b.privateLinkId ?? b.eventTypeId,
    // Never disclose a pending guest’s private location if the organizer
    // later makes the parent event public or changes its location choices.
    location:
      b.status === "accepted"
        ? b.location
        : (calendarPolicy?.pendingLocation ??
          (!e || e.hideLocation || (!calendarPolicy && b.location !== e.location)
            ? "Provided after confirmation"
            : b.location)),
    disableCancelling: e?.disableCancelling ?? false,
    disableRescheduling: !movable(b, now, e) || moveLocked(b, e, now),
    cancellationReasonRequired: reasonRequired(e),
    rescheduleBefore:
      e?.reschedulingCutoff &&
      !e.disableRescheduling &&
      !awaitingChange(b, now) &&
      b.start > iso(now)
        ? iso(Date.parse(b.start) - e.reschedulingCutoff * MINUTE)
        : null,
    bookAgain: freshLink(s, b, e, now),
  };
}
// Evaluate the whole offer before releasing the appointment. Reuse the
// public slot rules, skipping this booking's own time and buffers only.
// A stale organizer must never cancel a meeting for an empty offer.
function requestChange(
  s: CalendarState,
  b: Booking,
  e: EventType | undefined,
  now: number,
  raw: unknown,
  reason: string,
) {
  if (!e || !canRequestChange(b, e, now)) conflict("This meeting does not allow another time.");
  let expires = now + 30 * 24 * 60 * MINUTE;
  if (raw !== undefined && (!e.options || e.mode !== "personal"))
    invalid("New times are available for personal one-off invitations only.");
  if (e.options) {
    const supplied = raw !== undefined;
    const options = supplied
      ? parse(optionTimes, raw).sort()
      : (b.replacementOptions ?? e.options).filter((t) => t !== b.start);
    if (
      options.includes(b.start) ||
      new Set(options).size !== options.length ||
      options.some((t) => !t.endsWith(":00.000Z"))
    )
      invalid("Choose different times on whole minutes, excluding the original start.");
    const available = selectedTimes(s, { ...e, options }, now, options, b.uid)
      .map((row) => row.start)
      .sort();
    if (!available.length || (supplied && available.length !== options.length))
      conflict("A proposed time is unavailable. Choose new times before releasing the meeting.");
    expires = Math.min(expires, Date.parse(available.at(-1)!) - e.minimumBookingNotice * MINUTE);
    b.replacementOptions = available;
  } else if (b.timeOptions) {
    const alias = eventForMove(e, b);
    const available = selectedTimes(s, alias, now, b.timeOptions.starts, b.uid);
    if (!available.some((row) => row.start !== b.start))
      conflict("No other time is available. The meeting is unchanged.");
  }
  b.changeRequest = {
    requestedAt: iso(now),
    expiresAt: iso(expires),
    reason,
    priorStatus: b.status === "pending" ? "pending" : "accepted",
  };
  b.status = "cancelled";
}

export function changeBooking(
  s: CalendarState,
  b: Booking,
  action: string,
  body: Record<string, unknown>,
  now: number,
  owner: boolean,
  staff?: StaffChoice,
) {
  const e = s.events.find((e) => e.id === b.eventTypeId);
  if (!owner && action !== "cancel" && action !== "reschedule")
    fail(403, "forbidden", "Only the organizer can do that.");
  if (action === "tags") {
    const input = parse(v.strictObject({ tags: personalTags }), body);
    if (JSON.stringify(input.tags) !== JSON.stringify(b.tags ?? [])) {
      b.tags = input.tags;
      record(s, b, "tags", now);
    }
    return b;
  }
  if (action === "note") {
    b.privateNote = parse(notes, body.note);
    record(s, b, "note", now);
    return b;
  }
  const waiting = awaitingChange(b, now);
  if (waiting && action === "cancel") {
    delete b.changeRequest;
    record(s, b, "request_withdrawn", now, parse(notes, body.cancellationReason ?? ""));
    if (!owner) incomingBooking(s, b);
    return b;
  }
  if (!active(b) && !(waiting && action === "reschedule"))
    conflict("This booking is already closed.");
  if (action === "mark-absent") {
    if (b.status !== "accepted" || b.start > iso(now))
      conflict("Attendance can be marked once the meeting starts.");
    const host = attendance(b, body);
    function saveAttendance(row: Booking) {
      const any = row.absent || row.hostAbsent || row.absentGuests?.length;
      const reason = [
        row.hostAbsent ? "Host absent" : "",
        row.absent ? "Attendee absent" : "",
        row.absentGuests?.length ? row.absentGuests.length + " additional guests absent" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      record(s, row, any ? "absent" : "attended", now, reason);
    }
    if (host !== undefined && b.sessionUid)
      for (const other of s.bookings)
        if (
          other !== b &&
          other.sessionUid === b.sessionUid &&
          other.status === "accepted" &&
          !!other.hostAbsent !== host
        ) {
          other.hostAbsent = host;
          saveAttendance(other);
        }
    saveAttendance(b);
    return b;
  }
  const previousStart = b.start;
  const past = b.start <= iso(now);
  if (!waiting && past && !(action === "reschedule" && e?.allowReschedulingPastBookings))
    conflict("The meeting has already started.");
  let reason = "";
  switch (action) {
    case "confirm":
    case "decline":
      if (b.seatUid) invalid("Use the seat review endpoint for this booking.");
      if (b.status !== "pending") conflict("This booking has already been reviewed.");
      if (action === "confirm") verifyConfirmation(s, b);
      b.status = action === "confirm" ? "accepted" : "rejected";
      reason = parse(notes, body.reason ?? "");
      break;
    case "request-reschedule":
      reason = parse(v.pipe(notes, v.maxLength(500)), body.rescheduleReason ?? body.reason ?? "");
      requestChange(s, b, e, now, body.options, reason);
      break;
    case "cancel":
      if (!owner && e?.disableCancelling)
        fail(403, "forbidden", "Contact the organizer to cancel.");
      reason = parse(notes, body.cancellationReason ?? "");
      if (!reason && reasonRequired(e, owner)) invalid("Enter a cancellation reason.");
      b.status = "cancelled";
      if (body.cancelSubsequentBookings === true && b.seriesId) {
        for (const other of s.bookings)
          if (other.seriesId === b.seriesId && other.start > b.start && movable(other, now)) {
            const alreadyCancelled = !active(other);
            delete other.changeRequest;
            other.status = "cancelled";
            record(s, other, alreadyCancelled ? "request_withdrawn" : action, now, reason);
            if (!owner) incomingBooking(s, other);
          }
      }
      break;
    case "reschedule": {
      if (!e || !e.enabled || (!owner && moveLocked(b, e, now)))
        fail(403, "forbidden", "Contact the organizer to reschedule.");
      if (
        (waiting || past) &&
        e.bookerActiveBookingsLimit &&
        s.bookings.filter(
          (other) =>
            other.uid !== b.uid &&
            active(other) &&
            other.eventTypeId === e.id &&
            other.end > iso(now) &&
            sameAttendee(other.attendee, b.attendee),
        ).length >= e.bookerActiveBookingsLimit
      )
        conflict("You have reached the active booking limit for this link.");
      const start = parse(instant, body.start);
      if (start === b.start) invalid("Select a different time.");
      const length =
        body.lengthInMinutes === undefined
          ? b.lengthInMinutes
          : parse(duration, body.lengthInMinutes);
      const slot = choose(
        s,
        eligibleForRoute(
          eventForMove(e, b, owner),
          bookingRoute(s, b.uid),
          staff?.hostId ??
            (e.mode === "roundRobin" && body.rescheduleWithSameHost === true
              ? b.hostIds[0]
              : undefined),
        ),
        now,
        start,
        length,
        { booking: b.uid, override: staff?.override },
      );
      checkReviewed(staff, slot.overrideReasons);
      if (
        s.bookings.some(
          (other) =>
            other.uid !== b.uid &&
            active(other) &&
            other.eventTypeId === e.id &&
            other.start === start &&
            sameAttendee(other.attendee, b.attendee),
        )
      )
        conflict("You already booked this time.");
      const reasonText = parse(notes, body.reschedulingReason ?? "");
      if (!owner) checkReason(e, reasonText);
      const resized =
        length !== b.lengthInMinutes ? " (" + b.lengthInMinutes + " → " + length + " min)" : "";
      reason = b.start + " → " + start + resized + " " + reasonText;
      const { cohort, ...seat } = seating(s, e, start, slot.end, b);
      Object.assign(b, seat);
      if (b.sessionUid) {
        b.location = cohort?.location ?? e.location;
        if (b.calendarPolicy) {
          const preview =
            cohort?.calendarPolicy?.pendingLocation ??
            (e.hideLocation ? "Provided after confirmation" : undefined);
          if (preview !== undefined) b.calendarPolicy.pendingLocation = preview;
          else delete b.calendarPolicy.pendingLocation;
        }
      }
      if (past) {
        b.absent = false;
        delete b.hostAbsent;
        delete b.absentGuests;
      }
      b.start = start;
      b.end = slot.end;
      b.lengthInMinutes = length;
      b.hostIds = slot.hostIds;
      b.hostNames = names(s, slot.hostIds, b.organizerName);
      b.before = e.beforeEventBuffer;
      b.after = e.afterEventBuffer;
      auditOverride(s, b, staff, slot.overrideReasons, now);
      if (b.changeRequest) {
        b.status = b.changeRequest.priorStatus;
        delete b.changeRequest;
      }
      if (!owner && e.confirmationPolicy) b.status = "pending";
      break;
    }
    case "guests": {
      addGuests(s, b, body, now);
      validateGuests(b.attendee.email, b.guests, requireValue(e));
      break;
    }
    case "location": {
      const value = changedPlace(body);
      // Per-booking edits never publish a private URL or phone number
      // on a pending receipt, even if the original place was public.
      const update = (row: Booking) => {
        row.location = value;
        if (row.calendarPolicy)
          row.calendarPolicy.pendingLocation = value ? "Provided after confirmation" : "";
      };
      update(b);
      if (b.sessionUid)
        for (const o of s.bookings)
          if (o.uid !== b.uid && o.sessionUid === b.sessionUid && active(o)) {
            update(o);
            record(s, o, action, now);
          }
      break;
    }
    default:
      fail(404, "unknown", "Unknown booking action.");
  }
  record(s, b, action, now, reason);
  if (!owner) incomingBooking(s, b, previousStart);
  return b;
}
