import * as v from "valibot";
import { parse, invalid } from "./errors";
import {
  privatePath,
  publicPath,
  int,
  awaitingChange,
  type CalendarState,
  type Booking,
  type EventType,
} from "./model";
import { bookingRoute } from "./routedHost";
import { iso } from "./time";

// Accept both the Cal v2 settings objects and the existing Anveio booleans.
// Persist one shape so every booking path evaluates the same policy.
const cancel = v.strictObject({ disabled: v.boolean() });
const move = v.strictObject({
  disabled: v.optional(v.boolean(), false),
  minutesBefore: v.optional(int(1, 525600)),
});
export function normalizePolicies(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const data = { ...raw } as Record<string, unknown>;
  for (const key of [
    "seats",
    "recurrence",
    "confirmationPolicy",
    "bookingLimitsCount",
    "bookingLimitsDuration",
  ]) {
    const value = data[key];
    if (!value || typeof value !== "object" || !("disabled" in value)) continue;
    const { disabled, ...config } = value;
    if (disabled === false) data[key] = config;
    else if (disabled === true && !Object.keys(config).length)
      data[key] = key.startsWith("bookingLimits") ? {} : null;
    else invalid("Specify settings or disable them separately.");
  }
  if (typeof data.disableCancelling === "object")
    data.disableCancelling = parse(cancel, data.disableCancelling).disabled;
  if (typeof data.disableRescheduling === "object") {
    const { disabled, minutesBefore } = parse(move, data.disableRescheduling);
    if (disabled && minutesBefore) invalid("Choose a cutoff or disable rescheduling.");
    data.disableRescheduling = disabled;
    data.reschedulingCutoff = minutesBefore ?? 0;
  }
  return data;
}

export function freshLink(s: CalendarState, b: Booking, e: EventType | undefined, now: number) {
  if (
    !e?.enabled ||
    !e.allowReschedulingCancelledBookings ||
    b.status !== "cancelled" ||
    awaitingChange(b, now) ||
    e.options ||
    e.consumed ||
    (e.expiresAt && e.expiresAt <= iso(now)) ||
    b.sequenceBooking ||
    bookingRoute(s, b.uid)
  )
    return null;
  if (!b.privateLinkId) return publicPath(e, s);
  const alias = s.links.find((l) => l.id === b.privateLinkId && l.eventTypeId === e.id);
  if (
    !alias ||
    alias.timeOptions ||
    (alias.expiresAt && alias.expiresAt <= iso(now)) ||
    (alias.maxUsageCount !== -1 && alias.uses >= alias.maxUsageCount)
  )
    return null;
  return privatePath(alias.id);
}
