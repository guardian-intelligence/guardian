import { type CalendarState } from "./model";
import type { Gathering } from "./eventModel";
import {
  messageInput,
  type MessageInput,
  type MessageCounts,
  type MessageDraft,
} from "./audienceModel";
import { conflict, invalid, parse, requireValue } from "./errors";
import { digits } from "./defaultQuestions";
import { paginate, unknown, type Call } from "./request";
import { iso, MINUTE } from "./time";

function matches(s: CalendarState, e: Gathering, input: MessageInput, at: number): MessageCounts {
  const series = e.kind === "series";
  const ids = new Set(
    e.sessions
      .filter(
        (x) =>
          !x.cancelledAt &&
          (input.sessionId ? x.id === input.sessionId : !series || x.endTime > iso(at)),
      )
      .map((x) => x.id),
  );
  const addresses = input.contactTagId
    ? new Set(s.contacts.filter((c) => c.tagIds.includes(input.contactTagId!)).map((c) => c.email))
    : null;
  const recipients = new Set<string>(),
    phones = new Set<string>();
  for (const row of s.registrations) {
    if (row.eventId !== e.id || !ids.has(row.sessionId)) continue;
    if (input.locationId && input.locationId !== row.locationId) continue;
    if (input.checkedIn !== undefined && input.checkedIn !== !!row.checkedInAt) continue;
    const response = row.rsvpResponse ?? "YES";
    if (
      input.segment === "PENDING"
        ? row.state !== "pending"
        : row.state !== "confirmed" || response !== (input.segment === "MAYBE" ? "MAYBE" : "YES")
    )
      continue;
    const { email, phoneNumber } = row.attendee;
    if (addresses && (!email || !addresses.has(email))) continue;
    if (email) recipients.add(email);
    else if (phoneNumber) phones.add(digits(phoneNumber)!);
  }
  return { recipientCount: recipients.size, skippedPhoneCount: phones.size, textRecipientCount: 0 };
}
function validate(s: CalendarState, e: Gathering, input: MessageInput, now: number) {
  if (e.state !== "published") conflict("This event is not open.");
  if (input.locationId && !e.locations.some((l) => l.id === input.locationId))
    invalid("Choose a location of this event.");
  if (input.contactTagId && !s.contactTags.some((t) => t.id === input.contactTagId))
    invalid("Choose a saved contact tag.");
  if (input.sessionId && e.kind !== "series") invalid("Select a session only for a series.");
  if (input.checkedIn !== undefined && e.kind === "series" && !input.sessionId)
    invalid("Choose a session to filter by check-in.");
  const session = input.sessionId
    ? e.sessions.find((x) => x.id === input.sessionId && !x.cancelledAt)
    : undefined;
  if (input.sessionId && !session) invalid("Choose a session of this event.");
  const end = (session ?? e.sessions.filter((x) => !x.cancelledAt).at(-1))!.endTime;
  const cutoff = Date.parse(end) + (e.kind === "series" && !session ? 0 : 7 * 86400000);
  if (now >= cutoff) conflict("The message window has ended.");
  if (
    input.scheduledAt &&
    (Date.parse(input.scheduledAt) < now + 5 * MINUTE || Date.parse(input.scheduledAt) >= cutoff)
  )
    invalid("Choose a time at least 5 minutes ahead, within the message window.");
}
// The first read or write at the deadline computes a local preview. A write
// freezes its counts. This is not a queue and never initiates network traffic.
export function settlePreviews(s: CalendarState, now: number) {
  for (const row of s.eventMessages) {
    if (row.status !== "SCHEDULED_PREVIEW" || !row.scheduledAt) continue;
    const e = s.gatherings.find((x) => x.id === row.eventId);
    if (
      !e ||
      e.state !== "published" ||
      (row.sessionId && !e.sessions.some((x) => x.id === row.sessionId && !x.cancelledAt))
    )
      row.status = "CANCELLED";
    else if (row.scheduledAt <= iso(now)) {
      Object.assign(row, matches(s, e, row, Date.parse(row.scheduledAt)));
      row.status = "PREVIEW";
    }
  }
}
export function messagePreviews(s: CalendarState, e: Gathering, req: Call) {
  const { parts, q, now, method } = req,
    id = parts[3],
    action = parts[4];
  const rows = s.eventMessages.filter((x) => x.eventId === e.id);
  if (!id && method === "GET")
    return paginate(
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)),
      q,
      (x) => x.id,
    );
  if (method !== "POST") return unknown();
  if (id && action === "cancel") {
    const row = requireValue(rows.find((r) => r.id === id));
    if (row.status !== "SCHEDULED_PREVIEW" || !row.scheduledAt || row.scheduledAt <= iso(now))
      conflict("Only a future preview can be cancelled.");
    row.status = "CANCELLED";
    return { id, status: row.status };
  }
  if (id) return unknown();
  const input = parse(messageInput, req.body);
  validate(s, e, input, now);
  const counts = matches(s, e, input, input.scheduledAt ? Date.parse(input.scheduledAt) : now);
  const result = { ...input, ...counts };
  if (q.get("preview") === "true") return { ...result, status: "PREVIEW" };
  const expected = req.headers.get("x-anveio-recipient-count");
  if (expected !== null && String(counts.recipientCount) !== expected)
    conflict("The recipient count changed. Review the updated list first.");
  const row: MessageDraft = {
    ...result,
    id: crypto.randomUUID(),
    eventId: e.id,
    createdAt: iso(now),
    status: input.scheduledAt ? "SCHEDULED_PREVIEW" : "PREVIEW",
  };
  s.eventMessages.push(row);
  return row;
}
