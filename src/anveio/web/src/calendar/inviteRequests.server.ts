import { createHash } from "node:crypto";
import { aliasDetails } from "./aliasState";
import { deadline } from "./deadline";
import { conflict, fail, invalid } from "./errors";
import type { CalendarState } from "./model";
import { eventOutput } from "./questionRoutes";
import type { Call } from "./request";
import { iso, MINUTE } from "./time";

// Called only after owner authentication, in the same transaction as the save.
// No draft contents or booking credentials belong in the retry record.
export function invitationRequest(s: CalendarState, req: Call, save: () => unknown) {
  const { method, headers, parts, now, body } = req;
  const lookup = method === "GET";
  const key = headers.get("idempotency-key");
  if (key === null && !lookup) return save();
  if (!key || !/^[A-Za-z0-9._:-]{16,128}$/.test(key))
    invalid("Use a unique idempotency key between 16 and 128 characters.");
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        method,
        parts,
        headers.get("if-match"),
        headers.get("cal-api-version"),
        body,
      ]),
    )
    .digest("hex");
  const current = iso(now);
  const old = s.inviteRequests.find((r) => r.key === key && r.until > current);
  if (old) {
    if (!lookup && old.digest !== digest)
      conflict("This key belongs to a different invitation request.");
    if (old.privateLinkId) {
      if (lookup) fail(404, "not_found", "No saved invitation was found for this request.");
      const parent = s.events.find((e) => e.id === old.eventTypeId);
      const link = s.links.find(
        (row) => row.id === old.privateLinkId && row.eventTypeId === old.eventTypeId,
      );
      if (!parent || !link) fail(410, "deleted", "This private link was removed.");
      const data = aliasDetails(parent, link, now, req.origin);
      // A successful edit can intentionally close an alias at its current
      // usage count. Replaying that edit must return the closed state.
      if (data.version !== old.version)
        conflict("This private link has changed. Check your links.");
      return data;
    }
    const e = s.events.find((item) => item.id === old.eventTypeId && item.options);
    if (!e) fail(410, "deleted", "This invitation was deleted. Check your links.");
    if (e.version !== old.version || e.consumed || (deadline(e) ?? "") <= current)
      conflict("This invitation has changed or expired. Check your links.");
    return eventOutput(e, req);
  }
  if (lookup) fail(404, "not_found", "No saved invitation was found for this request.");
  const result = save() as { id: string; version: number };
  s.inviteRequests.push({
    key,
    digest,
    ...(parts[0] === "event-types"
      ? { privateLinkId: result.id, eventTypeId: parts[1]! }
      : { eventTypeId: result.id }),
    version: result.version,
    until: iso(now + 1440 * MINUTE),
  });
  return result;
}
