import { pageAppearance } from "./appearance";
import { scheduleFor } from "./availability";
import { publicAbsences } from "./away";
import { iso } from "./time";
import { publicSequences } from "./sequenceBookings.server";
import { inspect } from "./sequenceCatalog.server";
import { serviceQuote } from "./discover";
import { requireValue } from "./errors";
import { unknown } from "./request";
import { eventBy, listing } from "./events";
import type { CalendarState } from "./model";

// Share the public projection across the booker, text documents and HTML metadata.
// Never fall through to organizer routes, even when the caller is signed in.
export function publicLink(
  s: CalendarState,
  parts: string[],
  now: number,
  listingId?: string | null,
) {
  const [kind, id, op, extra] = parts;
  if (kind === "public" && !extra) {
    const team = s.teams.find((t) => t.slug === id);
    if (!id || (!team && id !== s.profile.username)) return unknown();
    if (op) {
      const seq = team && s.sequences.find((x) => x.teamId === team.id && x.slug === op);
      if (seq) return requireValue(inspect(s, seq, now).page);
      const { e } = eventBy(s, { username: id, eventTypeSlug: op }, now);
      const info = listing(s, e, now);
      if (e.mode === "personal" && !e.teamId && !info.oneOff) {
        const visible = publicAbsences(s.away, scheduleFor(s, e.scheduleId), info);
        if (visible.length) info.absences = visible;
      }
      const service = listingId;
      if (service) info.discovery = serviceQuote(s, e.id, service, now);
      return info;
    }
    const { name, bio, theme } = team ?? s.profile;
    return {
      name,
      username: id,
      ...(team ? { team: true, sequences: publicSequences(s, team.id, now) } : {}),
      bio,
      ...(team ? { theme } : pageAppearance(s.profile)),
      ...(!team && s.profile.avatarUrl ? { avatarUrl: s.profile.avatarUrl } : {}),
      events: s.events
        .filter(
          (e) =>
            (e.teamId ?? null) === (team?.id ?? null) &&
            e.enabled &&
            !e.hidden &&
            !e.options &&
            (!e.expiresAt || e.expiresAt > iso(now)),
        )
        .map((e) => listing(s, e, now)),
    };
  }
  if (kind === "i" && id && !op) {
    const oneOff = s.events.find((e) => e.id === id && !!e.options);
    const { e, link } = eventBy(s, oneOff ? { eventTypeId: id } : { privateLinkId: id }, now);
    const info = listing(s, e, now, link);
    return link ? { ...info, id: link.id, slug: "", username: "" } : info;
  }
  return unknown();
}
