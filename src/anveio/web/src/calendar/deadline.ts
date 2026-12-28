import { clock, dateIn, dayLabel, iso, MINUTE } from "./time";

type Closing = {
  expiresAt?: string | null;
  options?: string[] | undefined;
  minimumBookingNotice?: number;
};
// A link can close before the last option, never after every start has fallen
// inside the notice period. Use the same rule for organizers and guests.
export function deadline(e: Closing, link?: Closing) {
  const last = e.options?.at(-1);
  const candidates = [
    e.expiresAt,
    link?.expiresAt,
    last && iso(Date.parse(last) - (e.minimumBookingNotice ?? 0) * MINUTE),
  ];
  return candidates.filter((t): t is string => !!t).sort()[0] ?? null;
}

export const deadlineLabel = (at: string, zone: string, h24 = false) =>
  dayLabel(dateIn(at, zone), "full") + " · " + clock(at, zone, h24, true);
