import type { EventType } from "./model";

// Domain rules are reusable. An invite bound to individual email addresses
// must neither copy those addresses nor silently drop its restrictions.
export function canReuse(e: EventType) {
  return (
    !!e.options &&
    e.mode === "personal" &&
    ![...e.bookingFields, ...(e.systemFields ?? [])].some((q) =>
      [...(q.requireEmails ?? []), ...(q.excludeEmails ?? [])].some(
        (rule) => rule.indexOf("@") > 0,
      ),
    )
  );
}

// Project only controls the one-off composer edits. Never derive this from
// a booking, use object rest, or send the previous choices as a starting point.
export function inviteTemplate(e: EventType) {
  return {
    title: e.title,
    organizerName: e.organizerName,
    timeZone: e.timeZone,
    lengthInMinutes: e.lengthInMinutes,
    minimumBookingNotice: e.minimumBookingNotice,
    beforeEventBuffer: e.beforeEventBuffer,
    afterEventBuffer: e.afterEventBuffer,
    allowGuests: e.allowGuests,
    bookingFields: e.bookingFields,
    systemFields: e.systemFields,
    confirmationPolicy: e.confirmationPolicy,
    hideLocation: e.hideLocation,
    holdOptions: e.holdOptions,
  };
}
