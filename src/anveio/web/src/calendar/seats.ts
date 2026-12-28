import * as v from "valibot";
import { active, idSchema, notes, type Booking, type CalendarState } from "./model";
import { changeBooking, record, verifyConfirmation } from "./bookings";
import { type Call, checkVersion, unknown } from "./request";
import { conflict, invalid, parse, requireValue } from "./errors";
import { iso } from "./time";

const selection = v.strictObject({
  seatUids: v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(500)),
  reason: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(1000))),
  versions: v.optional(v.record(idSchema, v.pipe(v.number(), v.integer(), v.minValue(1)))),
});
function members(s: CalendarState, uid: string) {
  const session = s.bookings.find((b) => b.uid === uid)?.sessionUid ?? uid;
  const seats = s.bookings.filter((b) => b.sessionUid === session);
  if (!seats.length) unknown();
  return seats;
}

export function seatAttendee(b: Booking) {
  return {
    ...b.attendee,
    seatUid: b.seatUid,
    bookingUid: b.uid,
    absent: b.absent,
    createdAt: b.createdAt,
    bookingFieldsResponses: b.bookingFieldsResponses,
    metadata: b.metadata,
    ...(b.status === "cancelled" ? { status: "cancelled" } : { confirmationStatus: b.status }),
  };
}
export function sessionSummary(rows: Booking[], specific?: Booking) {
  const b = specific ?? rows.find(active) ?? rows[0]!;
  const live = rows.filter(active);
  const visible = specific && !active(specific) ? [specific] : live;
  return {
    uid: b.sessionUid,
    eventTypeId: b.eventTypeId,
    title: b.title,
    hostNames: b.hostNames,
    start: b.start,
    end: b.end,
    lengthInMinutes: b.lengthInMinutes,
    location: b.location,
    occupiedSeats: live.length,
    status: live.some((b) => b.status === "accepted")
      ? "accepted"
      : live.length
        ? "pending"
        : "cancelled",
    ...(specific ? { seatUid: specific.seatUid } : {}),
    attendees: visible.map(seatAttendee),
  };
}
export function seatRoutes(s: CalendarState, req: Call) {
  const { parts, method, body, now } = req;
  const [, uid, action, step] = parts;
  if (!uid || parts.length > 4) return unknown();
  if (uid === "by-seat") {
    if (!action || step || method !== "GET") return unknown();
    const b = requireValue(s.bookings.find((r) => r.seatUid === action));
    return sessionSummary(members(s, b.sessionUid!), b);
  }
  const rows = members(s, uid);
  if (!action && method === "GET") return sessionSummary(rows);
  if (action === "attendees" && method === "GET") {
    const entries = rows.filter(active);
    return step
      ? seatAttendee(requireValue(entries.find((b) => b.seatUid === step)))
      : entries.map(seatAttendee);
  }
  if (method !== "POST") return unknown();
  if (!step && (action === "reschedule" || action === "cancel")) {
    const id = parse(idSchema, body.seatUid);
    const b = requireValue(rows.find((b) => b.seatUid === id));
    checkVersion(req, b.version);
    return changeBooking(s, b, action, body, now, true);
  }
  if (action !== "seats" || (step !== "confirm" && step !== "decline")) return unknown();
  const { seatUids, reason, versions } = parse(selection, body);
  if (new Set(seatUids).size !== seatUids.length) invalid("Select each seat only once.");
  const review = step === "confirm";
  if (review && reason) invalid("A reason applies only to declined seats.");
  const selected = seatUids.map((id) => requireValue(rows.find((b) => b.seatUid === id)));
  const changed = selected.filter((b) => b.status !== (review ? "accepted" : "rejected"));
  for (const b of selected) {
    if (!b.seatApproval) invalid("This meeting does not require approval.");
    if (versions && versions[b.seatUid!] !== b.version)
      conflict("A seat changed. Refresh the booking.");
    if (!active(b) && !(b.status === "rejected" && !review)) conflict("A seat has already closed.");
    if (b.start <= iso(now)) conflict("The meeting has already started.");
  }
  for (const b of changed) {
    if (review) verifyConfirmation(s, b);
    b.status = review ? "accepted" : "rejected";
    record(s, b, step, now, parse(notes, reason ?? ""));
  }
  const uids = changed.map((b) => b.seatUid);
  return review ? { confirmedSeatUids: uids } : { declinedSeatUids: uids };
}
