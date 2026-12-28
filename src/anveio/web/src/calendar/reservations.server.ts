import { createHash } from "node:crypto";
import { seriesAction } from "./seriesReview.server";
import { reserve } from "./bookings";
import { fail, conflict, invalid, parse, requireValue } from "./errors";
import { reserveSchema, type CalendarState, type PublicHold, type Reservation } from "./model";
import { type Call, unknown } from "./request";
import { iso, MINUTE } from "./time";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function view(
  {
    uid,
    start,
    end,
    expiresAt,
    privateLinkId,
    eventTypeId,
    reservationDuration,
    holdVersion = 1,
    series,
  }: Reservation,
  now: number,
): PublicHold {
  // Keep the reusable parent opaque, including on GET after a switch.
  const reference = privateLinkId ?? eventTypeId;
  return {
    reservationUid: uid,
    reservationUntil: expiresAt,
    ...(reservationDuration !== undefined ? { reservationDuration } : {}),
    eventTypeId: reference,
    slotStart: start,
    slotEnd: end,
    slotDuration: (Date.parse(end) - Date.parse(start)) / MINUTE,
    uid,
    start,
    end,
    expiresAt,
    reference,
    ...(series ? { series } : {}),
    holdVersion,
    serverTime: iso(now),
  };
}

// A booking attempt and a hold have different keys and different lifetimes.
// Keep just a digest and a short tombstone when a hold is released. A late
// retry must never reserve the time again or pick up a replacement hold.
export function reservationRequest(
  s: CalendarState,
  req: Call,
  uid: string | undefined,
  owner: boolean,
) {
  const { method, now, headers, q } = req;
  const active = (r: Reservation) => r.expiresAt > iso(now);
  if (uid) {
    const old = requireValue(s.reservations.find((r) => r.uid === uid && active(r)));
    if (req.parts[3] === "series") {
      const result = seriesAction(s, req, old);
      return result ?? view(old, now);
    }
    if (method === "GET") return view(old, now);
    if (method !== "PATCH" && method !== "DELETE") return unknown();
    // The invitation version and hold revision are independent. A different
    // tab can switch the held time without changing the invitation.
    const expected = headers.get("x-anveio-hold-version");
    const version = old.holdVersion ?? 1;
    if (expected !== null && expected !== String(version))
      fail(412, "hold_changed", "Your held time changed. Reload to see the current time.");
    s.reservations = s.reservations.filter((r) => r !== old);
    if (method === "DELETE") return { uid };
    const replacement = reserve(s, req, owner);
    replacement.uid = uid;
    replacement.holdVersion = version + 1;
    return view(replacement, now);
  }

  const key = headers.get("idempotency-key");
  const id = key && uuid.test(key) ? hash(key.toLowerCase()) : undefined;
  const existing = id ? s.reservations.find((r) => r.attemptId === id && active(r)) : undefined;
  if (method === "GET") {
    if (!existing || q.get("reference") !== (existing.privateLinkId ?? existing.eventTypeId))
      return fail(404, "not_found", "No active hold was found for this request.");
    return view(existing, now);
  }
  if (method !== "POST") return unknown();
  if (key === null) return view(reserve(s, req, owner), now);
  if (!id) invalid("Use a new random UUIDv4 for each hold attempt.");
  const input = parse(reserveSchema, req.body);
  const digest = hash(JSON.stringify([input, headers.get("if-match")]));
  const seen = s.holdRequests.find((row) => row.id === id && row.until > iso(now));
  if (seen) {
    if (seen.digest !== digest) conflict("This request key was already used for a different hold.");
    if (!existing)
      fail(409, "reservation_expired", "This hold is no longer active. Check the time again.");
    if (input.reservationDuration !== 5 && !owner)
      fail(401, "unauthorized", "Only the organizer can change the five-minute hold.");
    return view(existing, now);
  }
  const held = reserve(s, req, owner);
  held.attemptId = id;
  s.holdRequests.push({ id, digest, until: iso(now + 10 * MINUTE) });
  return view(held, now);
}
