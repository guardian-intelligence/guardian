import * as v from "valibot";
import {
  type CalendarState,
  type Booking,
  type EventType,
  idSchema,
  instant,
  notes,
} from "./model";
import { type Call, unknown, checkVersion } from "./request";
import { conflict, invalid, parse, requireValue } from "./errors";
import { eventForMove } from "./events";
import { diagnose, choose } from "./availability";
import { bookingRoute, eligibleForRoute } from "./routedHost";
import { record, changeBooking, createBookings, bookingAttempt } from "./bookings";
import { iso } from "./time";
import { restrictionLabels, type Restriction, type StaffChoice } from "./restrictions";
import { overrideQuery } from "./slotQuery";

const flags = v.strictObject({
  allowConflicts: v.optional(v.boolean(), false),
  allowBookingOutOfBounds: v.optional(v.boolean(), false),
  skipBookingLimits: v.optional(v.boolean(), false),
});
export function bookForHost(s: CalendarState, req: Call) {
  const { method, parts, body, headers, now } = req;
  const [, mode, hostId, uid, op] = parts;
  if (
    method !== "POST" ||
    !hostId ||
    parts.length > 5 ||
    ((uid || op) && (!uid || op !== "reschedule"))
  )
    return unknown();
  const {
    allowConflicts,
    allowBookingOutOfBounds,
    skipBookingLimits,
    expectedOverrides,
    ...input
  } = body;
  const config = parse(flags, { allowConflicts, allowBookingOutOfBounds, skipBookingLimits });
  if (mode !== "force" && (expectedOverrides !== undefined || Object.values(config).some(Boolean)))
    invalid("Overrides require an explicit organizer action.");
  const staff: StaffChoice = {
    hostId,
    ...(mode === "force" ? { override: { hostId, ...config } } : {}),
    expectedOverrides: parse(
      v.optional(
        v.pipe(
          v.array(v.picklist(Object.keys(restrictionLabels) as Restriction[])),
          v.maxLength(Object.keys(restrictionLabels).length),
        ),
      ),
      expectedOverrides,
    ),
  };
  const key = headers.get("idempotency-key");
  if (mode === "force" && headers.get("cal-api-version") === "2026-02-25") parse(idSchema, key);
  if (uid) {
    const attempt = bookingAttempt(s, key, now, { move: uid, input, staff });
    if (attempt.saved) return requireValue(attempt.saved[0]);
    const b = requireValue(s.bookings.find((b) => b.uid === uid));
    checkVersion(req, b.version);
    const saved = changeBooking(s, b, "reschedule", input, now, true, staff);
    attempt.remember([saved]);
    return saved;
  }
  const rows = createBookings(s, input, now, key, { staff, headers });
  return rows.length === 1 ? rows[0] : rows;
}
export function overrideHistory(s: CalendarState, b: Booking, q: URLSearchParams) {
  const after = q.get("after"),
    afterId = q.get("afterId");
  const entries = s.availabilityOverrides
    .filter((h) => h.bookingUid === b.uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const offset =
    after && afterId ? entries.findIndex((h) => h.id === afterId && h.createdAt === after) + 1 : 0;
  if ((after || afterId) && !offset) invalid("Check the override history cursor.");
  const items = entries.slice(offset, offset + 50);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      offset + items.length < entries.length && last
        ? { createdAt: last.createdAt, id: last.id }
        : null,
  };
}

function alternatives(s: CalendarState, b: Booking) {
  const original = requireValue(s.events.find((e) => e.id === b.eventTypeId));
  if (original.mode !== "roundRobin")
    invalid("Only round-robin links can change an assigned host.");
  const e = eligibleForRoute(original, bookingRoute(s, b.uid));
  return { ...e, hostIds: e.hostIds.filter((h) => !b.hostIds.includes(h)) };
}
export type Option = {
  uuid: string;
  name: string;
  avatarUrl: null;
  username: null;
  status: "available" | "unavailable";
};
export function reassignmentOptions(s: CalendarState, b: Booking, { q, now }: Call) {
  const e = alternatives(s, b);
  const search = q.get("search")?.trim().toLowerCase();
  const limit = Number(q.get("limit") ?? 20),
    cursor = q.get("cursor");
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    invalid("Choose between 1 and 50 results.");
  const rows: Option[] = e.hostIds.flatMap((id) => {
    const h = requireValue(s.hosts.find((x) => x.id === id));
    if (search && !h.name.toLowerCase().includes(search)) return [];
    const available =
      b.status === "accepted" &&
      b.start > iso(now) &&
      diagnose(s, { ...e, hostIds: [id] }, now, b.start, b.lengthInMinutes, { booking: b.uid })
        .available;
    return [
      {
        uuid: id,
        name: h.name,
        username: null,
        avatarUrl: null,
        status: available ? "available" : "unavailable",
      },
    ];
  });
  const offset = cursor ? rows.findIndex((o) => o.uuid === cursor) + 1 : 0;
  if (cursor && !offset) invalid("Check the reassignment cursor.");
  const options = rows.slice(offset, offset + limit);
  const hasMore = offset + options.length < rows.length;
  return { options, hasMore, nextCursor: hasMore ? options.at(-1)!.uuid : null };
}
export function reassign(s: CalendarState, b: Booking, { body, now }: Call, hostId?: string) {
  const { userUuid, reason } = parse(
    v.strictObject({ userUuid: v.optional(idSchema), reason: v.optional(notes, "") }),
    body,
  );
  if (userUuid && hostId && userUuid !== hostId) invalid("Choose one host.");
  const selected = hostId ?? userUuid;
  const e = alternatives(s, b);
  if (b.status !== "accepted" || b.start <= iso(now) || !e.enabled)
    conflict("Only upcoming confirmed bookings on active links can change host.");
  if (!e.hostIds.length) conflict("No other eligible host is available.");
  if (selected && !e.hostIds.includes(selected)) invalid("Choose another eligible host.");
  const slot = choose(
    s,
    selected ? { ...e, hostIds: [selected] } : e,
    now,
    b.start,
    b.lengthInMinutes,
    { booking: b.uid },
  );
  const host = requireValue(s.hosts.find((h) => h.id === slot.hostIds[0]));
  const previous = b.hostNames.join(", ");
  b.hostIds = slot.hostIds;
  b.hostNames = slot.hostIds.map((id) => requireValue(s.hosts.find((h) => h.id === id)).name);
  record(s, b, "reassign", now, previous + " → " + host.name + (reason ? " · " + reason : ""));
  return { bookingUid: b.uid, reassignedTo: { id: host.id, uuid: host.id, name: host.name } };
}

export function troubleshoot(s: CalendarState, e: EventType, { q, now }: Call) {
  const start = parse(instant, q.get("start"));
  const uid = q.get("bookingUid");
  const b = uid
    ? requireValue(s.bookings.find((b) => b.uid === uid && b.eventTypeId === e.id))
    : undefined;
  const selected = eligibleForRoute(
    b ? eventForMove(e, b, true) : e,
    b ? bookingRoute(s, b.uid) : undefined,
    q.get("hostId") ?? undefined,
  );
  const length = Number(q.get("duration") ?? b?.lengthInMinutes ?? e.lengthInMinutes);
  const host = q.get("overrideHost");
  return diagnose(s, selected, now, start, length, {
    booking: b?.uid,
    override: host ? overrideQuery(host, q) : undefined,
  });
}
