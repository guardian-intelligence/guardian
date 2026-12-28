import { deadline } from "./deadline";
import type { AlternativeTimes, CalendarState, EventType } from "./model";
import { iso } from "./time";

// A suggestion only applies to the version shown to the guest. It never
// reserves a slot or permits a guest to change the offer.
export function currentAlternatives(
  s: CalendarState,
  now: number,
  invite?: EventType,
): AlternativeTimes[] {
  if (!s.alternatives.length) return [];
  const at = iso(now),
    cutoff = iso(now - 30 * 86400000);
  const events = invite ? new Map([[invite.id, invite]]) : new Map(s.events.map((e) => [e.id, e]));
  return s.alternatives
    .filter((item) => {
      const e = events.get(item.eventTypeId);
      if (
        !e?.options ||
        !e.enabled ||
        e.consumed ||
        item.version !== e.version ||
        item.createdAt <= cutoff
      )
        return false;
      const by = deadline(e);
      return (!by || at < by) && item.starts.some((t) => t > at);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}
export function alternativesFor(s: CalendarState, now: number, e: EventType) {
  const alternatives = currentAlternatives(s, now, e);
  return alternatives.length ? { alternatives } : {};
}
