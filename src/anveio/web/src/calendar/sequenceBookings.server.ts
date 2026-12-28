import * as v from "valibot";
import {
  active,
  moveLocked,
  reasonRequired,
  bookingAttendeeSchema,
  line,
  answerSchema,
  instant,
  guestsSchema,
  notes,
  type CalendarState,
  type EventType,
} from "./model";
import { type Sequence, type Loop, type LoopReceipt } from "./sequenceModel";
import type { Call } from "./request";
import { unknown } from "./request";
import { atSegment, planSequence, sequenceSlots } from "./sequenceSlots";
import { fingerprint, inspect } from "./sequenceCatalog.server";
import { createBookings, changeBooking } from "./bookings";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { defaultMap } from "./defaultQuestions";
import { signal } from "./lifecycle";
import { iso } from "./time";

const schema = v.strictObject({
  start: instant,
  attendee: bookingAttendeeSchema,
  title: v.optional(line(240, 0)),
  bookingFieldsResponses: v.optional(v.record(v.string(), v.nullable(answerSchema)), {}),
  guests: v.optional(guestsSchema, []),
  notes: v.optional(notes, ""),
});
function records(s: CalendarState, loop: Loop) {
  return loop.bookingUids.map((uid) => requireValue(s.bookings.find((b) => b.uid === uid)));
}
function group(s: CalendarState, loop: Loop, now: number): LoopReceipt {
  const meetings = records(s, loop);
  const first = meetings[0]!;
  const source = s.sequences.find((seq) => seq.uid === loop.sequenceUid);
  const view = source ? inspect(s, source, now) : undefined;
  const anyOpen = meetings.some(active);
  const canMove =
    !!view?.links &&
    view.links.length === meetings.length &&
    meetings.every((b, index) => {
      const e = view.links![index]!;
      return (
        active(b) &&
        !moveLocked(b, e, now) &&
        b.eventTypeId === e.id &&
        b.lengthInMinutes === e.lengthInMinutes &&
        (index === 0 || b.start === meetings[index - 1]!.end)
      );
    });
  return {
    uid: loop.uid,
    title: loop.title,
    receiptId: loop.receiptId,
    sequenceUid: loop.sequenceUid,
    start: first.start,
    end: meetings.at(-1)!.end,
    zone: first.attendee.timeZone,
    canMove,
    cancellationReasonRequired: meetings.some(
      (b) => active(b) && reasonRequired(s.events.find((e) => e.id === b.eventTypeId)),
    ),
    canCancel:
      anyOpen &&
      meetings.every(
        (b) =>
          !active(b) ||
          (b.start > iso(now) && !s.events.find((e) => e.id === b.eventTypeId)?.disableCancelling),
      ),
    revision: fingerprint([meetings.map((b) => b.version), view?.page?.revision]),
    segments: meetings.map((b, position) => ({
      position,
      bookingUid: b.uid,
      receiptId: b.receiptId,
      title: b.title,
      start: b.start,
      end: b.end,
      status: b.status,
      hosts: b.hostNames.map((name) => ({ name })),
    })),
  };
}
function checkRevision(req: Call, rev: string) {
  const known = req.headers.get("if-match")?.replaceAll('"', "");
  if (known && known !== rev)
    fail(412, "outdated", "These meetings have changed. Reload to review the updated details.");
}
function plan(s: CalendarState, links: EventType[], now: number, start: string) {
  if (Date.parse(start) % 60000) invalid("Choose a whole minute.");
  const { path, position } = planSequence(s, links, now, start);
  return (
    path ??
    atSegment(position, () => conflict("This sequence is no longer available. Try another time."))
  );
}
function selected(e: EventType, hostIds: string[]) {
  return e.mode === "roundRobin" ? { hostId: hostIds[0]! } : undefined;
}
function book(s: CalendarState, seq: Sequence, view: ReturnType<typeof inspect>, req: Call) {
  const { now } = req;
  const input = parse(schema, req.body);
  const raw = req.headers.get("idempotency-key");
  const order = Object.entries(input.bookingFieldsResponses)
    .filter(([, v]) => v !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  const digest = fingerprint([
    seq.uid,
    input.start,
    input.attendee,
    order,
    input.notes,
    input.title,
    input.guests,
  ]);
  if (raw !== null && (!raw.trim() || raw.length > 255)) invalid("Check the idempotency key.");
  const key = raw
    ? "sequence/" + fingerprint([input.attendee.email || input.attendee.phoneNumber, raw])
    : null;
  const existing = key && s.requests.find((r) => r.key === key && r.until > iso(now));
  if (existing) {
    if (existing.digest !== digest) invalid("Use a new key for a different sequence request.");
    return group(s, requireValue(s.loops.find((l) => l.uid === existing.uids[0])), now);
  }
  const page = requireValue(view.page);
  const links = requireValue(view.links);
  checkRevision(req, page.revision);
  if (order.some(([k]) => !page.bookingFields.some((f) => f.slug === k)))
    invalid("Unknown booking field.");
  const answers = Object.fromEntries(order);
  const path = plan(s, links, now, input.start);
  const loop: Loop = {
    uid: crypto.randomUUID(),
    sequenceUid: seq.uid,
    title: seq.title,
    receiptId: crypto.randomUUID(),
    bookingUids: [],
    createdAt: iso(now),
  };
  for (const [position, step] of path.entries()) {
    const e = links[position]!;
    const system = defaultMap(e);
    const fields = Object.fromEntries(
      e.bookingFields
        .filter((f) => Object.hasOwn(answers, f.slug))
        .map((f) => [f.slug, answers[f.slug]]),
    );
    const b = atSegment(
      position,
      () =>
        createBookings(
          s,
          {
            start: step.start,
            attendee: {
              ...input.attendee,
              ...(system.email.hidden ? { email: "" } : {}),
              ...(system.attendeePhoneNumber.hidden ? { phoneNumber: undefined } : {}),
            },
            title: system.title.hidden ? undefined : input.title,
            eventTypeId: e.id,
            bookingFieldsResponses: fields,
            notes: system.notes.hidden ? "" : input.notes,
            guests: system.guests.hidden ? [] : input.guests,
          },
          now,
          null,
          {
            fromGuest: true,
            staff: selected(e, step.hostIds),
            sequenceBooking: {
              sequenceUid: seq.uid,
              uid: loop.uid,
              title: seq.title,
              position,
              size: links.length,
            },
          },
        )[0]!,
    );
    loop.bookingUids.push(b.uid);
  }
  s.loops.push(loop);
  if (key) s.requests.push({ key, digest, uids: [loop.uid], until: iso(now + 86400000) });
  const result = group(s, loop, now);
  const { uid, title, start, end } = result;
  signal(s, "SEQUENCE_BOOKING_CREATED", { uid, title, start, end }, now, undefined, undefined, {
    uid,
    start,
    end,
    sequence: { uid: seq.uid, title, teamId: seq.teamId },
    segments: result.segments.map(({ receiptId: _secret, ...segment }) => segment),
  });
  return result;
}
function receipt(s: CalendarState, req: Call) {
  const secret = req.headers.get("x-anveio-sequence");
  return requireValue(s.loops.find((l) => l.receiptId === secret));
}
function withoutGroup(s: CalendarState, loop: Loop) {
  return { ...s, bookings: s.bookings.filter((b) => !loop.bookingUids.includes(b.uid)) };
}
function manage(s: CalendarState, req: Call) {
  const loop = receipt(s, req);
  const {
    parts: [, action, extra],
    method,
    body,
    now,
  } = req;
  const info = group(s, loop, now);
  if (!action && method === "GET") return info;
  if (extra || method !== "POST") return unknown();
  checkRevision(req, info.revision);
  const rows = records(s, loop);
  if (action === "cancel") {
    if (!info.canCancel) conflict("Check the individual meetings before cancelling.");
    for (const [i, b] of rows.entries())
      if (active(b))
        atSegment(i, () =>
          changeBooking(
            s,
            b,
            "cancel",
            { cancellationReason: body.cancellationReason },
            now,
            false,
          ),
        );
  } else if (action === "reschedule") {
    if (!info.canMove) conflict("These meetings must now be changed individually.");
    const start = parse(instant, body.start);
    const seq = requireValue(s.sequences.find((x) => x.uid === loop.sequenceUid));
    const links = requireValue(inspect(s, seq, now).links);
    const moving = withoutGroup(s, loop);
    const path = plan(moving, links, now, start);
    // Move the original rows, preserving receipts, approval rules, and history.
    // Prior placements of the same group must not block an overlapping move.
    const original = s.bookings;
    s.bookings = moving.bookings;
    try {
      for (const [i, b] of rows.entries()) {
        s.bookings.push(b);
        const slot = path[i]!;
        atSegment(i, () =>
          changeBooking(
            s,
            b,
            "reschedule",
            {
              start: slot.start,
              reschedulingReason: defaultMap(links[i]!).rescheduleReason.hidden
                ? ""
                : body.reschedulingReason,
            },
            now,
            false,
            selected(links[i]!, slot.hostIds),
          ),
        );
      }
    } finally {
      s.bookings = original;
    }
  } else return unknown();
  return group(s, loop, now);
}

export function sequenceRoutes(s: CalendarState, req: Call) {
  const {
    parts: [kind, id, op, extra],
    method,
    now,
    q,
  } = req;
  if (kind === "sequence-booking") return manage(s, req);
  if (!id || extra) return unknown();
  const seq = requireValue(s.sequences.find((x) => x.uid === id));
  const view = inspect(s, seq, now);
  if (!op && method === "GET") return requireValue(view.page);
  if (op === "bookings" && method === "POST") return book(s, seq, view, req);
  if (op === "slots" && method === "GET") {
    if (!view.links) return q.get("format") === "days" ? [] : {};
    const uid = q.get("sequenceBookingUidToReschedule");
    if (!uid) return sequenceSlots(s, view.links, q, now);
    const loop = receipt(s, req);
    if (loop.uid !== uid || loop.sequenceUid !== id) return unknown();
    if (!group(s, loop, now).canMove) conflict("These meetings can no longer be moved together.");
    return sequenceSlots(withoutGroup(s, loop), view.links, q, now);
  }
  return unknown();
}

export function publicSequences(s: CalendarState, teamId: string, now: number) {
  return s.sequences
    .filter((seq) => seq.teamId === teamId)
    .filter((seq) =>
      seq.segments.every((ref) => s.events.some((e) => e.id === ref.eventTypeId && !e.hidden)),
    )
    .flatMap((seq) => {
      const page = inspect(s, seq, now).page;
      if (!page) return [];
      const { uid, title, description, totalLengthMinutes, segments } = page;
      return [
        { uid, title, description, totalLengthMinutes, slug: seq.slug, count: segments.length },
      ];
    });
}
