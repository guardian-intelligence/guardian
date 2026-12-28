import { awaitingChange, type CalendarState } from "./model";
import { MINUTE } from "./time";

// A proposal protects every alternative against other links, but its own
// guests can still claim any of them. Derive holds from the invitation so
// editing, pausing, expiring or accepting it cannot strand a reservation.
// While a reschedule is open, its private options take the place of the
// spent offer. No timer or cleanup worker is needed to release either.
export function offeredTimes(
  s: Pick<CalendarState, "events" | "bookings">,
  now: number,
  exceptId?: string,
) {
  const pending = new Map(
    s.bookings
      .filter((b) => b.replacementOptions && awaitingChange(b, now))
      .map((b) => [b.eventTypeId, b]),
  );
  return s.events.flatMap((e) => {
    if (!e.holdOptions || !e.options || !e.enabled || e.id === exceptId) return [];
    const change = e.consumed ? pending.get(e.id) : undefined;
    if (e.consumed && !change) return [];
    const deadline = change ? change.changeRequest!.expiresAt : e.expiresAt;
    const expiry = deadline ? Date.parse(deadline) : Infinity;
    if (expiry <= now) return [];
    return (change?.replacementOptions ?? e.options).flatMap((start) => {
      const value = Date.parse(start);
      const expiresAt = Math.min(expiry, value - e.minimumBookingNotice * MINUTE);
      if (expiresAt <= now) return [];
      return [
        {
          eventTypeId: e.id,
          bookingUid: change?.uid,
          start: value,
          end: value + e.lengthInMinutes * MINUTE,
          pre: value - e.beforeEventBuffer * MINUTE,
          post: value + (e.lengthInMinutes + e.afterEventBuffer) * MINUTE,
          expiresAt,
        },
      ];
    });
  });
}
