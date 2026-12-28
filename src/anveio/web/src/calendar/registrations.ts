import { internationalPhone, sameAttendee } from "./defaultQuestions";
import * as v from "valibot";
import { type CalendarState, idSchema, line } from "./model";
import {
  type CheckInResult,
  type EventSession,
  type Gathering,
  type Registration,
  type RegistrationState,
  type Ticket,
  type PublicEvent,
  guestSchema,
  liveRegistration,
  statuses,
  takesSeat,
} from "./eventModel";
import { checkAnswers, publicQuestions } from "./questions";
import { checkVersion, unknown, type Call } from "./request";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { signal } from "./lifecycle";
import { iso, MINUTE } from "./time";
import type { HookTrigger } from "./workflows";

const approveBatch = v.strictObject({
  search: v.optional(line(255, 0)),
  sessionId: v.optional(idSchema),
  locationId: v.optional(idSchema),
});
const notifications: Partial<Record<RegistrationState, HookTrigger>> = {
  confirmed: "CAL_EVENT_REGISTRATION_CONFIRMED",
  pending: "CAL_EVENT_REGISTRATION_REQUESTED",
  waitlisted: "CAL_EVENT_REGISTRATION_WAITLISTED",
  declined: "CAL_EVENT_REGISTRATION_DECLINED",
  cancelled: "CAL_EVENT_REGISTRATION_CANCELLED",
};
function notify(s: CalendarState, e: Gathering, r: Registration, now: number) {
  const trigger = notifications[r.state];
  if (trigger)
    signal(
      s,
      trigger,
      {
        eventId: e.id,
        title: e.title,
        sessionId: r.sessionId,
        registrationId: r.id,
        status: r.state,
      },
      now,
    );
}
function change(
  s: CalendarState,
  e: Gathering,
  r: Registration,
  state: RegistrationState,
  now: number,
  until: string | null = null,
) {
  r.state = state;
  if (state === "cancelled" || state === "declined") r.rsvpResponse = "NO";
  if (state === "confirmed") r.checkInToken ??= crypto.randomUUID();
  r.updatedAt = iso(now);
  r.offerUntil = until;
  r.version++;
  notify(s, e, r, now);
}
export const forSession = (s: CalendarState, session: EventSession) =>
  s.registrations.filter((r) => r.sessionId === session.id);
function hasRoom(e: Gathering, rows: Registration[], locationId: string | null) {
  const taken = rows.filter(takesSeat);
  if (e.capacity && taken.length >= e.capacity) return false;
  const max = e.locations.find((l) => l.id === locationId)?.capacity;
  return !max || taken.filter((r) => r.locationId === locationId).length < max;
}
export function checkCapacity(e: Gathering, rows: Registration[]) {
  const taken = rows.filter(takesSeat);
  if (e.capacity && taken.length > e.capacity)
    conflict("Capacity is below the number of confirmed or held seats.");
  if (
    e.locations.some(
      (l) => l.capacity && taken.filter((r) => r.locationId === l.id).length > l.capacity,
    )
  )
    conflict("This location already has more confirmed or held seats.");
}
export function offerSeats(s: CalendarState, e: Gathering, session: EventSession, now: number) {
  if (
    !e.waitlistEnabled ||
    !e.autoOffer ||
    session.cancelledAt ||
    e.state !== "published" ||
    session.startTime <= iso(now)
  )
    return;
  const rows = forSession(s, session);
  const waiting = rows
    .filter((r) => r.state === "waitlisted")
    .sort((a, b) => a.sequence - b.sequence);
  for (const guest of waiting) {
    if (!hasRoom(e, rows, guest.locationId)) continue;
    change(
      s,
      e,
      guest,
      "offered",
      now,
      iso(Math.min(now + 10 * MINUTE, Date.parse(session.startTime))),
    );
  }
}
// Reconstruct elapsed holds relative to their deadlines, even if nobody had
// the event page open. The next successful write persists this projection.
export function expireOffers(s: CalendarState, now: number) {
  if (!s.registrations.some((r) => r.offerUntil && r.offerUntil <= iso(now))) return;
  for (const e of s.gatherings)
    for (const session of e.sessions) {
      const rows = forSession(s, session);
      for (;;) {
        const expired = rows
          .filter((r) => r.state === "offered" && r.offerUntil && r.offerUntil <= iso(now))
          .sort((a, b) => a.offerUntil!.localeCompare(b.offerUntil!))[0];
        if (!expired) break;
        const at = Date.parse(expired.offerUntil!);
        change(s, e, expired, "expired", at);
        offerSeats(s, e, session, at);
      }
    }
}
export function cancelSession(s: CalendarState, e: Gathering, session: EventSession, now: number) {
  if (session.cancelledAt) return;
  session.cancelledAt = iso(now);
  for (const row of forSession(s, session))
    if (liveRegistration(row)) change(s, e, row, "cancelled", now);
}
function closed(e: Gathering, session: EventSession, now: number) {
  const at = iso(now);
  if (e.state !== "published" || session.cancelledAt) return "This event was cancelled.";
  if (session.endTime <= at) return "This event has ended.";
  if (session.startTime <= at) return "This event has started.";
  if (e.registrationOpensAt && at < e.registrationOpensAt)
    return "Registration has not opened yet.";
  if (e.registrationClosesAt && at >= e.registrationClosesAt) return "Registration has closed.";
  return "";
}
export function publicEvent(s: CalendarState, e: Gathering, now: number): PublicEvent {
  const team = s.teams.find((t) => t.id === e.teamId);
  const { name, bio } = team ?? s.profile;
  const username = team?.slug ?? s.profile.username;
  const hosts =
    e.showPresentedBy && team
      ? [
          { name: s.profile.name },
          ...(e.hosts ?? []).flatMap((x) => {
            const person = s.hosts.find((h) => h.id === x.userId);
            return person ? [{ name: person.name }] : [];
          }),
        ]
      : [];
  const {
    title,
    description,
    slug,
    timeZone,
    kind,
    category,
    theme,
    guestList,
    showPresentedBy,
    registrationFields,
    schedule,
    waitlistEnabled,
    requiresApproval,
    state,
  } = e;
  return {
    title,
    description,
    slug,
    timeZone,
    kind,
    category,
    theme,
    guestList,
    showPresentedBy,
    registrationFields: publicQuestions(registrationFields),
    schedule,
    waitlistEnabled,
    requiresApproval,
    state,
    ...(e.cover ? { cover: e.cover } : {}),
    background: e.background ?? null,
    lineup: e.lineup ?? null,
    liveStreams: e.liveStreams ?? [],
    organizer: { name, username, bio },
    hosts,
    locations: e.locations.map((l) => ({
      id: l.id,
      type: l.type,
      label: l.label || (l.type === "link" ? "Online" : "In person"),
      address: l.type === "address" ? l.address : "",
    })),
    sessions: e.sessions.map((session) => {
      const rows = forSession(s, session),
        confirmed = rows.filter((r) => r.state === "confirmed" && r.rsvpResponse !== "MAYBE");
      const fullLocations = e.locations.filter((l) => !hasRoom(e, rows, l.id)).map((l) => l.id);
      const full = e.locations.length
        ? fullLocations.length === e.locations.length
        : !hasRoom(e, rows, null);
      const closedReason =
        closed(e, session, now) || (full && !e.waitlistEnabled ? "This event is full." : "");
      return {
        ...session,
        closedReason,
        full,
        fullLocations,
        open: !closedReason,
        count: e.guestList === "hidden" ? null : confirmed.length,
        names:
          e.guestList === "names"
            ? confirmed.filter((r) => r.shareName).map((r) => r.attendee.name)
            : [],
      };
    }),
  };
}
function ticket(s: CalendarState, e: Gathering, r: Registration, now: number): Ticket {
  const waiting = s.registrations.filter(
    (item) =>
      item.sessionId === r.sessionId &&
      item.state === "waitlisted" &&
      item.sequence < r.sequence &&
      (!e.locations.some((l) => l.capacity) || item.locationId === r.locationId),
  );
  const place = e.locations.find((l) => l.id === r.locationId);
  const registration = { ...r };
  if (r.state !== "confirmed" || e.state !== "published") delete registration.checkInToken;
  return {
    registration,
    event: publicEvent(s, e, now),
    position: r.state === "waitlisted" ? waiting.length + 1 : null,
    location: !place
      ? ""
      : place.type === "address"
        ? place.address
        : r.state === "confirmed"
          ? place.link
          : "Available after confirmation",
  };
}
export function attendeeRoutes(s: CalendarState, req: Call) {
  const { parts, now, method, body, headers } = req;
  const [kind, key, action, extra] = parts;
  if (kind === "e" && key && !extra) {
    const e = requireValue(s.gatherings.find((e) => e.slug === key && e.state !== "draft"));
    if (!action && method === "GET") return publicEvent(s, e, now);
    if (action === "register" && method === "POST") {
      const input = parse(guestSchema, body);
      const { email, phoneNumber } = input.attendee;
      if (!email && !phoneNumber) invalid("Enter an email or phone number.");
      if (phoneNumber !== undefined && !internationalPhone(phoneNumber))
        invalid("Use a phone number with country code.");
      const session = requireValue(
        input.sessionId
          ? e.sessions.find((x) => x.id === input.sessionId)
          : e.sessions.length === 1
            ? e.sessions[0]
            : undefined,
        "Choose a session.",
      );
      const problem = closed(e, session, now);
      if (problem) fail(410, "closed", problem);
      checkAnswers(e.registrationFields, input.answers);
      const locationId = input.locationId ?? (e.locations.length === 1 ? e.locations[0]!.id : null);
      if ((e.locations.length || locationId) && !e.locations.some((l) => l.id === locationId))
        invalid("Choose an event location.");
      const rows = forSession(s, session);
      if (rows.some((r) => liveRegistration(r) && sameAttendee(r.attendee, input.attendee)))
        conflict("This address has a registration for this session.");
      const available = hasRoom(e, rows, locationId);
      if (!available && !e.waitlistEnabled) conflict("No seats remain for this session.");
      const row: Registration = {
        ...input,
        locationId,
        id: crypto.randomUUID(),
        receiptId: crypto.randomUUID(),
        eventId: e.id,
        sessionId: session.id,
        state: available ? (e.requiresApproval ? "pending" : "confirmed") : "waitlisted",
        sequence: rows.length + 1,
        createdAt: iso(now),
        updatedAt: iso(now),
        checkedInAt: null,
        offerUntil: null,
        version: 1,
      };
      if (row.state === "confirmed") row.checkInToken = crypto.randomUUID();
      s.registrations.push(row);
      notify(s, e, row, now);
      return ticket(s, e, row, now);
    }
  }
  if (kind === "rsvp" && !action) {
    const ref = parse(idSchema, headers.get("x-anveio-registration"));
    const row = requireValue(s.registrations.find((r) => r.receiptId === ref));
    const e = requireValue(s.gatherings.find((e) => e.id === row.eventId));
    const session = requireValue(e.sessions.find((a) => a.id === row.sessionId));
    if (!key && method === "GET") return ticket(s, e, row, now);
    if (method === "POST" && (key === "confirm" || key === "cancel" || key === "response")) {
      checkVersion(req, row.version);
      if (
        !liveRegistration(row) ||
        !!row.checkedInAt ||
        session.startTime <= iso(now) ||
        session.cancelledAt ||
        e.state !== "published"
      )
        fail(410, "closed", "This registration can no longer be changed.");
      if (key === "response") {
        if (row.state !== "confirmed") conflict("Confirm your place first.");
        const { rsvpResponse } = parse(
          v.strictObject({ rsvpResponse: v.picklist(["YES", "MAYBE", "NO"]) }),
          body,
        );
        if (rsvpResponse === "NO") {
          change(s, e, row, "cancelled", now);
          offerSeats(s, e, session, now);
        } else if (row.rsvpResponse !== rsvpResponse) {
          row.rsvpResponse = rsvpResponse;
          row.version++;
          row.updatedAt = iso(now);
        }
      } else if (key === "confirm") {
        if (row.state !== "offered" || !row.offerUntil || row.offerUntil <= iso(now))
          conflict("There is no active seat offer.");
        change(s, e, row, "confirmed", now);
      } else {
        change(s, e, row, "cancelled", now);
        offerSeats(s, e, session, now);
      }
      return ticket(s, e, row, now);
    }
  }
  return unknown();
}
const checkInRequest = v.strictObject({ checkInToken: line(256), sessionId: v.optional(idSchema) });
function markCheckIn(row: Registration, now: number, check: boolean) {
  if (!!row.checkedInAt === check) return;
  row.checkedInAt = check ? iso(now) : null;
  row.updatedAt = iso(now);
  row.version++;
}
function redeem(e: Gathering, rows: Registration[], req: Call): CheckInResult {
  const { checkInToken, sessionId } = parse(checkInRequest, req.body);
  const row = requireValue(
    rows.find((r) => r.checkInToken === checkInToken && (!sessionId || sessionId === r.sessionId)),
    "This pass isn't valid for the selected event and session.",
  );
  const session = requireValue(e.sessions.find((x) => x.id === row.sessionId));
  const active = e.state === "published" && !session.cancelledAt;
  const kind =
    !active || row.state !== "confirmed"
      ? "not_confirmed"
      : row.checkedInAt
        ? "already_checked_in"
        : "checked_in";
  if (kind === "checked_in") markCheckIn(row, req.now, true);
  return {
    kind,
    registration: {
      id: row.id,
      sessionId: row.sessionId,
      state: row.state,
      name: row.attendee.name,
    },
    checkedInAt: row.checkedInAt,
    status: active ? row.state.toUpperCase() : "CANCELLED",
  };
}
export function registrationAdmin(s: CalendarState, e: Gathering, req: Call) {
  const { parts, method, body, now, q } = req;
  const [, , op, id, action] = parts;
  const rows = s.registrations
    .filter(
      (r) => r.eventId === e.id && (!q.get("sessionId") || r.sessionId === q.get("sessionId")),
    )
    .sort((a, b) => a.sequence - b.sequence);
  if (op === "check-ins" && method === "POST" && !id) return redeem(e, rows, req);
  if (op === "bookings" && method === "GET" && !id) return rows;
  if (op !== "registrations" || parts.length > 5) return unknown();
  if (id === "counts" && !action && method === "GET")
    return Object.fromEntries([
      ...statuses.map((status) => [status, rows.filter((r) => r.state === status).length]),
      ["checkedIn", rows.filter((r) => r.checkedInAt).length],
    ]);
  if (id === "approve-all" && !action && method === "POST") {
    const input = parse(approveBatch, body);
    let approved = 0;
    for (const r of rows) {
      if (
        r.state !== "pending" ||
        (input.locationId && r.locationId !== input.locationId) ||
        (input.sessionId && r.sessionId !== input.sessionId)
      )
        continue;
      if (
        input.search &&
        !(r.attendee.name + " " + r.attendee.email)
          .toLowerCase()
          .includes(input.search.toLowerCase())
      )
        continue;
      const session = requireValue(e.sessions.find((x) => x.id === r.sessionId));
      if (session.startTime > iso(now) && hasRoom(e, forSession(s, session), r.locationId)) {
        change(s, e, r, "confirmed", now);
        approved++;
      }
    }
    return { approved };
  }
  const row = requireValue(rows.find((r) => r.id === id));
  const session = requireValue(e.sessions.find((x) => x.id === row.sessionId));
  if (action === "check-in" && (method === "POST" || method === "DELETE")) {
    if (row.state !== "confirmed" || session.cancelledAt || e.state !== "published")
      conflict("Check-in requires a confirmed seat.");
    markCheckIn(row, now, method === "POST");
    return row;
  }
  if (method === "POST" && (action === "approve" || action === "decline")) {
    if (session.startTime <= iso(now) || !liveRegistration(row) || row.checkedInAt)
      conflict("This registration is closed.");
    if (action === "approve") {
      if (row.state === "confirmed") conflict("Already confirmed.");
      if (!takesSeat(row) && !hasRoom(e, forSession(s, session), row.locationId))
        conflict("Capacity has been reached.");
      change(s, e, row, "confirmed", now);
    } else {
      change(s, e, row, "declined", now);
      offerSeats(s, e, session, now);
    }
    return row;
  }
  return unknown();
}
