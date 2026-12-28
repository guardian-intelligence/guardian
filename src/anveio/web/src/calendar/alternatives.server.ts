import { assertOpen } from "./availability";
import { incomingAlternatives } from "./activity";
import { invalid, fail, requireValue, parse } from "./errors";
import { alternativeTimes, type CalendarState, type AlternativeTimes } from "./model";
import type { Call } from "./request";
import { iso } from "./time";

// The public response deliberately excludes other guests' choices, receipts,
// contact details, busy times and the organizer's availability decisions.
export function suggestAlternatives(s: CalendarState, req: Call, id: string) {
  const { now, headers, body, q } = req;
  if (q.size) invalid("Send the suggested times in the request body only.");
  const e = requireValue(
    s.events.find(
      (item) => item.id === id && item.mode === "personal" && item.options && !item.teamId,
    ),
  );
  assertOpen(e, undefined, now);
  const version = headers.get("if-match");
  if (version !== String(e.version) && version !== '"' + e.version + '"')
    fail(
      412,
      "outdated",
      "This invitation changed. Check the updated options before suggesting times.",
    );
  const { starts, timeZone } = parse(alternativeTimes, body);
  if (new Set(starts).size !== starts.length || starts.some((t) => !t.endsWith(":00.000Z")))
    invalid("Choose distinct times on whole minutes.");
  if (starts.some((t) => Date.parse(t) <= now || Date.parse(t) > now + 366 * 86400000))
    invalid("Suggest times in the next 366 days.");
  starts.sort();
  // Expired rows were pruned in the write transaction. Retries after an
  // interrupted response must not consume another entry or relight the bell.
  const existing = s.alternatives.filter((r) => r.eventTypeId === id && r.version === e.version);
  const received = { received: true };
  if (existing.some((r) => r.starts.join(",") === starts.join(","))) return received;
  if (existing.length >= 3)
    fail(
      429,
      "limit",
      "This invitation can’t take more suggestions. Contact the organizer directly.",
    );
  const item: AlternativeTimes = {
    id: crypto.randomUUID(),
    eventTypeId: id,
    version: e.version,
    starts,
    timeZone,
    createdAt: iso(now),
  };
  s.alternatives.push(item);
  incomingAlternatives(s, item);
  return received;
}
