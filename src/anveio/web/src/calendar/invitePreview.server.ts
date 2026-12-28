import * as v from "valibot";
import type { InviteStatus } from "./restrictions";
import { alternativesFor } from "./alternatives";
import { canReuse } from "./inviteTemplate";
import { awaitingChange, canRequestChange } from "./model";
import { inspectInvite } from "./availability";
import { deadline } from "./deadline";
import { conflict, invalid, parse, requireValue } from "./errors";
import { eventSchema, idSchema, instant, type CalendarState, type EventType } from "./model";
import { iso } from "./time";
import type { Call } from "./request";

const candidates = v.pipe(v.array(instant), v.minLength(1), v.maxLength(48));

export function previewInvite(s: CalendarState, req: Call) {
  const options = parse(candidates, req.q.getAll("start"));
  if (options.some((t) => !t.endsWith(":00.000Z")) || new Set(options).size !== options.length)
    invalid("Choose distinct times on whole minutes.");
  if (req.q.has("bookingUid")) {
    const id = parse(idSchema, req.q.get("eventTypeId"));
    const uid = parse(idSchema, req.q.get("bookingUid"));
    const e = requireValue(
      s.events.find((row) => row.id === id && !!row.options && row.mode === "personal"),
    );
    const b = requireValue(s.bookings.find((row) => row.uid === uid && row.eventTypeId === e.id));
    if (
      !canRequestChange(b, e, req.now) ||
      Number(req.q.get("lengthInMinutes")) !== b.lengthInMinutes
    )
      conflict("Check the original appointment before choosing new times.");
    // A replacement can never override buffers, duration or notice.
    return inspectInvite(s, { ...e, options }, req.now, b);
  }
  return inspectInvite(s, inviteDraft(s, req, options), req.now);
}

export function inviteDraft(s: CalendarState, { q, now }: Call, options: string[]): EventType {
  const id = q.has("eventTypeId") ? parse(idSchema, q.get("eventTypeId")) : null;
  const saved = id
    ? requireValue(s.events.find((e) => e.id === id && !!e.options && e.mode === "personal"))
    : null;
  if (saved?.consumed) conflict("This one-off invite has already been used.");
  const minutes = (key: string, fallback = 0) =>
    q.has(key) ? Number(q.get(key) || NaN) : fallback;
  const input = parse(eventSchema, {
    title: "One-off invite",
    timeZone: q.get("timeZone") ?? saved?.timeZone ?? s.profile.timeZone,
    lengthInMinutes: minutes("lengthInMinutes", saved?.lengthInMinutes),
    beforeEventBuffer: minutes("beforeEventBuffer", saved?.beforeEventBuffer),
    afterEventBuffer: minutes("afterEventBuffer", saved?.afterEventBuffer),
    minimumBookingNotice: minutes("minimumBookingNotice", saved?.minimumBookingNotice),
  });
  return {
    ...(saved ?? input),
    id: saved?.id ?? "preview",
    version: saved?.version ?? 0,
    slug: saved?.slug ?? "",
    createdAt: saved?.createdAt ?? iso(now),
    lengthInMinutes: input.lengthInMinutes,
    beforeEventBuffer: input.beforeEventBuffer,
    afterEventBuffer: input.afterEventBuffer,
    minimumBookingNotice: input.minimumBookingNotice,
    timeZone: input.timeZone,
    enabled: true,
    consumed: false,
    expiresAt: null,
    options,
  };
}

// Batch the status of currently open links. Displaying the Bookings tab must
// never reserve a slot or create an individual fetch per invitation.
export function openInviteChecks(s: CalendarState, now: number) {
  return s.events.flatMap((e) => {
    if (
      !e.options ||
      e.mode !== "personal" ||
      !e.enabled ||
      e.consumed ||
      (deadline(e) ?? "") <= iso(now)
    )
      return [];
    return [{ id: e.id, version: e.version, options: inspectInvite(s, e, now) }];
  });
}

export function inviteStatus(s: CalendarState, e: EventType, now: number): InviteStatus {
  if (!e.options || e.mode !== "personal") invalid("Select a personal invitation.");
  const ends = deadline(e);
  // The original link stays consumed after a decline or cancellation. Always
  // show the current appointment time, including changes made via its receipt.
  const b = e.consumed ? s.bookings.find((b) => b.eventTypeId === e.id) : undefined;
  const state = b
    ? awaitingChange(b, now)
      ? "reschedule"
      : b.status
    : e.consumed
      ? "used"
      : ends && ends <= iso(now)
        ? "expired"
        : !e.enabled
          ? "paused"
          : "open";
  return {
    id: e.id,
    version: e.version,
    title: e.title,
    lengthInMinutes: e.lengthInMinutes,
    timeZone: e.timeZone ?? s.profile.timeZone,
    holdOptions: !!e.holdOptions,
    fixedZone: !!e.lockTimeZoneToggleOnBookingPage,
    canReuse: canReuse(e),
    deadline: ends,
    state,
    options: state === "open" ? inspectInvite(s, e, now) : [],
    ...alternativesFor(s, now, e),
    ...(b
      ? {
          booking: {
            uid: b.uid,
            name: b.attendee.name,
            guestTimeZone: b.attendee.timeZone,
            start: b.start,
            end: b.end,
          },
        }
      : {}),
  };
}
