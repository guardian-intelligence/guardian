import { eventImage, validateImages, removeUnusedPhoto } from "./eventImages.server";
import { messagePreviews } from "./messagePreviews.server";
import { invitationDrafts } from "./invitationDrafts.server";
import { candidates, coHostDrafts, listEvents, roster } from "./eventHosts";
import type { Team } from "./teamModel";
import * as v from "valibot";
import { offeredTimes } from "./optionHolds";
import { calendarCoverage, conflictsFor, intersects, externalBusy } from "./calendarModel";
import { active, heldWindows, line, slugify, type CalendarState } from "./model";
import {
  addSessionsSchema,
  coordinatesSchema,
  generalSchema,
  newEventSchema,
  placeSchema,
  presents,
  sessionSchema,
  type EventSession,
  type Gathering,
  type SessionTime,
  type Place,
} from "./eventModel";
import { conflict, invalid, parse, requireValue } from "./errors";
import { dateIn, dayAt, instants, iso, MINUTE, nthDate, wall } from "./time";
import { checkVersion, unknown, type Call } from "./request";
import { validateQuestions } from "./questions";
import {
  cancelSession,
  checkCapacity,
  forSession,
  offerSeats,
  registrationAdmin,
} from "./registrations";

type Times = v.InferOutput<typeof addSessionsSchema>;
function expand({ startTime, endTime, repeat }: Times, zone: string) {
  const initial = wall(startTime, zone);
  const duration = Date.parse(endTime) - Date.parse(startTime);
  const times: SessionTime[] = [{ startTime, endTime }];
  if (repeat)
    for (let i = 1; i < repeat.count; i++) {
      const date =
        repeat.frequency === "daily"
          ? dayAt(initial.date, i)
          : nthDate(initial.date, repeat.frequency, i);
      const t = instants(date, initial.time, zone)[0];
      if (!t) invalid("A session falls inside a time change. Choose another start.");
      times.push({ startTime: iso(t), endTime: iso(t + duration) });
    }
  return times;
}
function makeSession(input: SessionTime): EventSession {
  return {
    startTime: input.startTime,
    endTime: input.endTime,
    id: crypto.randomUUID(),
    cancelledAt: null,
  };
}
function update(e: Gathering, action: string, now: number, reason = "") {
  e.updatedAt = iso(now);
  e.version++;
  e.history.push({ at: iso(now), action, reason });
}
export function eventConflict(
  s: CalendarState,
  start: number,
  end: number,
  hostId: string,
  except?: string,
) {
  return s.gatherings.some(
    (e) =>
      e.id !== except &&
      presents(e, hostId) &&
      e.state === "published" &&
      e.sessions.some(
        (t) => !t.cancelledAt && Date.parse(t.startTime) < end && Date.parse(t.endTime) > start,
      ),
  );
}
function validate(s: CalendarState, e: Gathering, now: number) {
  if (!e.slug) invalid("Enter an event URL.");
  if (s.gatherings.some((x) => x.id !== e.id && x.slug === e.slug))
    conflict("This event URL is in use.");
  validateQuestions(e.registrationFields);
  validateImages(s, e);
  const hosts = roster(s, e);
  const schedules = new Set([
    s.schedules.find((x) => x.isDefault)!.id,
    ...s.hosts.filter((h) => hosts.has(h.id)).map((h) => h.scheduleId),
  ]);
  const checks =
    e.state === "published"
      ? s.schedules
          .filter((x) => schedules.has(x.id))
          .map((schedule) => ({
            schedule,
            conflicts: conflictsFor(s, schedule.id),
            through: calendarCoverage(s, schedule.id),
          }))
      : [];
  if (e.waitlistEnabled && !e.capacity && !e.locations.some((l) => l.capacity))
    invalid("Set capacity before enabling the waitlist.");
  if (
    e.registrationOpensAt &&
    e.registrationClosesAt &&
    e.registrationClosesAt <= e.registrationOpensAt
  )
    invalid("Registration must open before it closes.");
  if (e.sessions.length > 52) invalid("A series can have up to 52 sessions.");
  if (e.locations.length > 10) invalid("An event can have up to 10 locations.");
  if (e.kind === "single" && e.sessions.length !== 1)
    invalid("Choose a series for multiple sessions.");
  e.sessions.sort((a, b) => a.startTime.localeCompare(b.startTime));
  const live = e.sessions.filter((x) => !x.cancelledAt);
  if (!live.length) invalid("Keep one session or cancel the event.");
  if (e.registrationOpensAt && e.registrationOpensAt >= live.at(-1)!.startTime)
    invalid("Open registration before the event starts.");
  for (const item of e.schedule)
    if (item.endTime && (!item.startTime || item.endTime <= item.startTime))
      invalid("Check the agenda times.");
  for (const [i, row] of live.entries()) {
    const start = Date.parse(row.startTime),
      end = Date.parse(row.endTime);
    if (end <= start || start % MINUTE || end % MINUTE)
      invalid("Use whole minutes and choose an end after the start.");
    if (i && live[i - 1]!.endTime > row.startTime) invalid("Sessions must not overlap.");
    checkCapacity(e, forSession(s, row));
    if (e.state === "published" && row.endTime > iso(now)) {
      const busy =
        eventConflict(s, start, end, "owner", e.id) ||
        (hosts.has("owner") && externalBusy(s, start, end)) ||
        checks.some(
          ({ conflicts, schedule, through }) =>
            end > through ||
            intersects(conflicts, row.startTime, row.endTime) ||
            s.away.some(
              (a) =>
                (!a.scheduleId || a.scheduleId === schedule.id) &&
                a.start <= dateIn(end - 1, schedule.timeZone) &&
                a.end >= dateIn(start, schedule.timeZone),
            ),
        ) ||
        s.hostAbsences.some(
          (a) => hosts.has(a.hostId) && a.start < row.endTime && a.end > row.startTime,
        ) ||
        s.busy.some(
          (b) =>
            (!b.scheduleId || schedules.has(b.scheduleId)) &&
            Date.parse(b.start) < end &&
            Date.parse(b.end) > start,
        ) ||
        s.bookings.some(
          (b) =>
            active(b) &&
            b.hostIds.some((id) => hosts.has(id)) &&
            Date.parse(b.start) - b.before * MINUTE < end &&
            Date.parse(b.end) + b.after * MINUTE > start,
        ) ||
        offeredTimes(s, now).some((r) => r.pre < end && r.post > start) ||
        heldWindows(s.reservations).some(
          (r) =>
            r.hostIds.some((id) => hosts.has(id)) &&
            r.expiresAt > iso(now) &&
            Date.parse(r.start) - r.before * MINUTE < end &&
            Date.parse(r.end) + r.after * MINUTE > start,
        );
      if (busy) conflict("A session overlaps another event, meeting, hold or blocked time.");
    }
  }
}
function future(rows: SessionTime[], now: number) {
  if (rows.some((x) => x.startTime <= iso(now))) invalid("Choose a future start.");
}
function newEvent(s: CalendarState, body: Call["body"], now: number, team?: Team) {
  const { kind, repeat, additionalSessions, startTime, endTime, locations, ...config } = parse(
    newEventSchema,
    body,
  );
  const sessions = [
    ...expand({ startTime, endTime, repeat }, config.timeZone),
    ...additionalSessions,
  ].map(makeSession);
  future(sessions, now);
  const e: Gathering = {
    ...config,
    ...(team ? { teamId: team.id } : {}),
    id: crypto.randomUUID(),
    kind,
    state: "draft",
    slug: config.slug ?? slugify(config.title),
    coordinates: null,
    sessions,
    locations: locations.map((l) => ({ ...l, id: crypto.randomUUID() })),
    createdAt: iso(now),
    updatedAt: iso(now),
    version: 0,
    history: [],
  };
  validate(s, e, now);
  update(e, "created", now);
  s.gatherings.push(e);
  return e;
}
function editEvent(s: CalendarState, e: Gathering, body: Call["body"], now: number) {
  const { startTime, endTime, ...input } = body;
  if (e.state === "cancelled") conflict("This event is cancelled.");
  const old = Object.fromEntries(
    Object.keys(generalSchema.entries).map((key) => [key, e[key as keyof Gathering]]),
  );
  const next = parse(generalSchema, { ...old, ...input });
  if (e.state === "published" && next.slug !== e.slug)
    conflict("Published event URLs cannot change.");
  Object.assign(e, next);
  if (startTime || endTime) {
    if (e.kind === "series") invalid("Edit individual sessions for a series.");
    editSession(e.sessions[0]!, { startTime, endTime }, now);
  }
  validate(s, e, now);
  if (body.capacity !== undefined || body.waitlistEnabled === false)
    for (const x of e.sessions) offerSeats(s, e, x, now);
  update(e, "updated", now);
  return e;
}
function editSession(row: EventSession, raw: unknown, now: number) {
  if (row.cancelledAt || row.startTime <= iso(now))
    conflict("This session has already started or was cancelled.");
  const times = parse(sessionSchema, raw);
  future([times], now);
  Object.assign(row, times);
}
function sessions(s: CalendarState, e: Gathering, req: Call) {
  const { method, parts, body, now } = req;
  const [, , , id, action] = parts;
  const item = id ? requireValue(e.sessions.find((r) => r.id === id)) : undefined;
  if (method === "GET" && !action) return item ?? e.sessions;
  if (e.state === "cancelled") conflict("This event is cancelled.");
  if (!item && method === "POST" && e.kind === "series") {
    const rows = expand(parse(addSessionsSchema, body), e.timeZone).map(makeSession);
    future(rows, now);
    e.sessions.push(...rows);
    validate(s, e, now);
    update(e, "sessions_added", now);
    return rows;
  }
  if (!item) return unknown();
  if (method === "PATCH" && !action) {
    editSession(item, body, now);
    validate(s, e, now);
    for (const r of forSession(s, item))
      if (r.offerUntil && r.offerUntil > item.startTime) r.offerUntil = item.startTime;
    update(e, "session_updated", now);
    return item;
  }
  if ((method === "DELETE" && !action) || (method === "POST" && action === "cancel")) {
    if (item.cancelledAt || item.startTime <= iso(now)) conflict("This session cannot be removed.");
    if (e.sessions.filter((x) => !x.cancelledAt).length === 1)
      conflict("Cancel the entire event instead.");
    if (method === "DELETE") {
      if (forSession(s, item).length) conflict("Cancel sessions that already have registrations.");
      e.sessions = e.sessions.filter((x) => x !== item);
      update(e, "session_removed", now);
    } else {
      cancelSession(s, e, item, now);
      update(e, "session_cancelled", now, parse(line(500, 0), body.reason ?? ""));
    }
    return item;
  }
  return unknown();
}
function locations(s: CalendarState, e: Gathering, req: Call) {
  const { method, parts, body, now } = req;
  const id = parts[3];
  if (parts[4]) return unknown();
  if (method === "GET" && !id) return e.locations;
  if (e.state === "cancelled") conflict("This event is cancelled.");
  const row = id ? requireValue(e.locations.find((l) => l.id === id)) : undefined;
  let changed: Place;
  if (method === "DELETE" && row) {
    if (s.registrations.some((r) => r.locationId === id))
      conflict("This location has registrations.");
    e.locations = e.locations.filter((x) => x !== row);
    changed = row;
  } else if (method === "POST" && !row) {
    changed = { ...parse(placeSchema, body), id: crypto.randomUUID() };
    e.locations.push(changed);
  } else if (method === "PATCH" && row) {
    const { id: _id, ...old } = row;
    changed = { ...parse(placeSchema, { ...old, ...body }), id: row.id };
    e.locations[e.locations.indexOf(row)] = changed;
  } else return unknown();
  validate(s, e, now);
  for (const x of e.sessions) offerSeats(s, e, x, now);
  update(e, "locations_updated", now);
  return changed;
}
export function eventAdmin(s: CalendarState, req: Call, team?: Team) {
  const { method, parts, body, now } = req;
  const [, id, action, sub] = parts;
  if (parts.length > 5) return unknown();
  if (!id) {
    if (method === "GET") return listEvents(s, req, team);
    if (method === "POST") return newEvent(s, body, now, team);
    return unknown();
  }
  const e = requireValue(s.gatherings.find((e) => e.id === id));
  if (action === "bookings" || action === "registrations" || action === "check-ins")
    return registrationAdmin(s, e, req);
  checkVersion(req, e.version);
  if (action === "person-avatar" && sub && parts.length === 4 && method === "DELETE")
    return removeUnusedPhoto(s, e, sub);
  if (action === "person-avatar" || action === "cover-image")
    return eventImage(s, req, e, (action) => update(e, action, now));
  if (action === "invitations") return invitationDrafts(s, e, req);
  if (action === "messages") return messagePreviews(s, e, req);
  if (action === "host-candidates") return candidates(s, e, req);
  if (action === "co-hosts") return coHostDrafts(e, req, (action) => update(e, action, now));
  if (action === "sessions") return sessions(s, e, req);
  if (action === "locations") return locations(s, e, req);
  if (sub) return unknown();
  if (!action) {
    if (method === "GET") return e;
    if (method === "PATCH") return editEvent(s, e, body, now);
    if (method === "DELETE") {
      if (e.state === "published" || s.registrations.some((r) => r.eventId === e.id))
        conflict("Only unpublished events without registrations can be removed.");
      s.gatherings = s.gatherings.filter((x) => x !== e);
      s.eventMedia = s.eventMedia.filter((x) => x.eventId !== e.id);
      s.eventDrafts = s.eventDrafts.filter((x) => x.eventId !== e.id);
      s.eventMessages = s.eventMessages.filter((x) => x.eventId !== e.id);
      return { id };
    }
  }
  if (action === "history" && method === "GET") return e.history;
  if (action === "coordinates") {
    if (method === "GET") return e.coordinates;
    if (method === "PATCH" && e.state !== "cancelled") {
      e.coordinates = parse(coordinatesSchema, body);
      update(e, "coordinates_updated", now);
      return e.coordinates;
    }
  }
  if (action === "publish" && method === "POST") {
    if (e.state !== "draft") conflict("Only a draft can be published.");
    future(e.sessions, now);
    e.state = "published";
    validate(s, e, now);
    update(e, "published", now);
    return e;
  }
  if (action === "cancel" && method === "POST") {
    if (e.state !== "published") conflict("Only a published event can be cancelled.");
    e.state = "cancelled";
    for (const session of e.sessions)
      if (session.endTime > iso(now)) cancelSession(s, e, session, now);
    update(e, "cancelled", now, parse(line(500, 0), body.reason ?? ""));
    return e;
  }
  return unknown();
}
