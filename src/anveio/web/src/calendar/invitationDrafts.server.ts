import * as v from "valibot";
import { type CalendarState, email } from "./model";
import { eventPage, liveRegistration, type Gathering } from "./eventModel";
import {
  type InvitationDraft,
  type InvitationPreview,
  invitationInput,
  phoneInput,
} from "./audienceModel";
import { conflict, invalid, parse, requireValue } from "./errors";
import { digits } from "./defaultQuestions";
import { unknown, type Call } from "./request";
import { iso } from "./time";

const capacity = 200;
function available(e: Gathering, now: number) {
  if (e.state !== "published" || !e.sessions.some((x) => !x.cancelledAt && x.startTime > iso(now)))
    conflict("Open registration for a future session first.");
}
function emailsFrom(s: CalendarState, e: Gathering, req: Call, drafts: InvitationDraft[]) {
  const { emails, contactIds, contactTagIds, pastEventUuids, hostNote } = parse(
    invitationInput,
    req.body,
  );
  if (!(emails.length || contactIds.length || contactTagIds.length || pastEventUuids.length))
    invalid("Choose people, contact tags or a previous event.");
  if (
    contactIds.some((id) => !s.contacts.some((x) => x.id === id)) ||
    contactTagIds.some((id) => !s.contactTags.some((x) => x.id === id))
  )
    invalid("Choose existing contacts and tags.");
  const dry = req.q.get("preview") === "true";
  const result: InvitationPreview = {
    status: dry ? "PREVIEW" : "DRAFT",
    invitedCount: 0,
    draftCount: 0,
    skippedAlreadyInvited: 0,
    skippedAlreadyRegistered: 0,
    skippedOnCooldown: 0,
    skippedInvalid: 0,
    failedCount: 0,
    skippedNoEmail: 0,
    outcomes: [],
    contactOutcomes: [],
  };
  const recipients = [...emails];
  for (const c of s.contacts) {
    if (!contactIds.includes(c.id) && !c.tagIds.some((t) => contactTagIds.includes(t))) continue;
    if (c.email) recipients.push(c.email);
    else {
      result.skippedNoEmail++;
      result.contactOutcomes.push({ contactId: c.id, reason: "skipped_no_email" });
    }
  }
  const sources = new Set(
    s.gatherings
      .filter((item) => item.id !== e.id && pastEventUuids.includes(item.id))
      .map((item) => item.id),
  );
  const previous = new Set(
    s.registrations
      .filter((r) => r.state === "confirmed" && sources.has(r.eventId) && !!r.attendee.email)
      .map((r) => r.attendee.email),
  );
  recipients.push(...previous);
  const seen = new Set<string>();
  const attending = new Set(
    s.registrations
      .filter((r) => r.eventId === e.id && liveRegistration(r))
      .map((r) => r.attendee.email),
  );
  const existing = new Set(
    drafts.map((x) =>
      x.channel === "EMAIL" ? x.email : s.contacts.find((c) => c.id === x.contactId)?.email,
    ),
  );
  const next: InvitationDraft[] = [];
  for (const raw of recipients) {
    const address = raw.trim().toLowerCase();
    let reason: InvitationPreview["outcomes"][number]["reason"];
    if (seen.has(address)) reason = "duplicate";
    else if (!v.is(email, address)) {
      reason = "invalid-format";
      result.skippedInvalid++;
    } else if (attending.has(address)) {
      reason = "already-registered";
      result.skippedAlreadyRegistered++;
    } else if (existing.has(address)) {
      reason = "already-invited";
      result.skippedAlreadyInvited++;
    } else {
      reason = "draft";
      next.push({
        id: crypto.randomUUID(),
        eventId: e.id,
        createdAt: iso(req.now),
        channel: "EMAIL",
        email: address,
        status: "DRAFT",
        hostNote,
      });
    }
    seen.add(address);
    if (seen.size > capacity || next.length + drafts.length > capacity)
      invalid("Choose up to 200 unique guests per event.");
    result.outcomes.push({ email: address, reason });
  }
  result.draftCount = next.length;
  if (!dry) s.eventDrafts.push(...next);
  return result;
}

export function invitationDrafts(s: CalendarState, e: Gathering, req: Call) {
  const { parts, body, method, now } = req;
  if (parts.length > 4) return unknown();
  const id = parts[3],
    rows = s.eventDrafts.filter((x) => x.eventId === e.id);
  if (method === "GET" && !id) return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (method === "DELETE" && id) {
    const row = requireValue(rows.find((x) => x.id === id));
    s.eventDrafts = s.eventDrafts.filter((x) => x !== row);
    return { id };
  }
  if (method !== "POST") return unknown();
  available(e, now);
  if (!id) return emailsFrom(s, e, req, rows);
  if (id !== "phone") return unknown();
  const { contactId, channel } = parse(phoneInput, body);
  const person = s.contacts.find((x) => x.id === contactId);
  if (!person?.phone || !digits(person.phone)) invalid("Choose a contact with a phone number.");
  if (
    s.registrations.some(
      (r) =>
        r.eventId === e.id &&
        liveRegistration(r) &&
        ((person.email && r.attendee.email === person.email) ||
          digits(r.attendee.phoneNumber) === digits(person.phone)),
    )
  )
    conflict("This contact already has a registration.");
  const existing = rows.find((x) => x.channel !== "EMAIL" && x.contactId === contactId);
  if (!existing && rows.length >= capacity)
    invalid("An event can have up to 200 draft invitations.");
  const record: InvitationDraft = existing ?? {
    id: crypto.randomUUID(),
    channel,
    contactId,
    status: "DRAFT",
    eventId: e.id,
    createdAt: iso(now),
    hostNote: "",
  };
  record.channel = channel;
  if (!existing) s.eventDrafts.push(record);
  // The public event page carries no phone, unique recipient link, or automatic RSVP.
  return {
    invitationId: record.id,
    inviteUrl: (req.origin ?? "") + eventPage(e.slug),
    channel,
    status: "DRAFT",
  };
}
