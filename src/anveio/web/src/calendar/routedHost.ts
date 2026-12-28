import type { CalendarState, EventType } from "./model";
import { conflict, invalid } from "./errors";
import { iso } from "./time";
import type { RoutingEntry } from "./routingModel";

export function routedEntry(
  s: CalendarState,
  e: EventType,
  responseId: string | undefined,
  now: number,
) {
  if (!responseId) return;
  const r = s.routingEntries.find((x) => x.id === responseId);
  if (
    !r ||
    r.eventTypeId !== e.id ||
    r.expiresAt <= iso(now) ||
    r.bookingUids.length ||
    !s.routingForms.some((f) => f.id === r.formId && f.enabled && f.version === r.version)
  ) {
    conflict("This form response cannot be used. Please start the form again.");
  }
  return r;
}

export function eligibleForRoute(
  e: EventType,
  r?: Pick<RoutingEntry, "hostIds">,
  selected?: string,
) {
  const ids = r?.hostIds ?? [];
  if (ids.length && (e.mode !== "roundRobin" || ids.some((id) => !e.hostIds.includes(id))))
    conflict("The routed hosts have changed. Please choose another time.");
  if (selected) {
    const allowed = e.mode === "personal" ? ["owner"] : ids.length ? ids : e.hostIds;
    if (!allowed.includes(selected)) invalid("Choose an eligible host on this link.");
    if (e.mode === "roundRobin") return { ...e, hostIds: [selected] };
  }
  return ids.length ? { ...e, hostIds: ids } : e;
}

export function bookingRoute(s: CalendarState, bookingUid: string) {
  return s.routingEntries.find((r) => r.bookingUids.includes(bookingUid));
}

export function checkDestinations(s: CalendarState, event: EventType, deleting = false) {
  for (const form of s.routingForms) {
    const outcomes = [...form.routes.map((r) => r.action), form.fallback];
    for (const action of outcomes) {
      if (action.type !== "eventTypeRedirectUrl" || action.eventTypeId !== event.id) continue;
      if (
        deleting ||
        event.options ||
        (action.hostIds.length &&
          (event.mode !== "roundRobin" || action.hostIds.some((id) => !event.hostIds.includes(id))))
      )
        conflict("Update the destination in “" + form.name + "” before changing this link.");
    }
  }
}
