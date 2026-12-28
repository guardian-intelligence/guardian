import { createHash } from "node:crypto";
import * as v from "valibot";
import { incomingProposal } from "./activity";
import { sameAttendee } from "./defaultQuestions";
import { bookingContext, createBookings } from "./bookings";
import { choose } from "./availability";
import { CalendarError, conflict, fail, invalid, parse, requireValue } from "./errors";
import { bookSchema, idSchema, instant, notes, type CalendarState } from "./model";
import type { Proposal, ProposalReceipt, ProposalReview } from "./proposalModel";
import { checkVersion, paginate, unknown, type Call } from "./request";
import { iso, MINUTE } from "./time";

const submitSchema = v.strictObject({
  ...v.omit(bookSchema, ["start", "reservationUid", "recurrenceCount", "recurrenceStarts"]).entries,
  starts: v.pipe(v.array(instant), v.minLength(1), v.maxLength(5)),
});
const confirmation = v.strictObject({ start: instant });
const decline = v.strictObject({ reason: v.optional(notes, "") });

// Pending proposals from an anonymous guest cannot block a host's schedule.
// Re-evaluate the original link, routing decision and availability at review.
export function remaining(s: CalendarState, p: Proposal, now: number) {
  const possible = new Set<string>();
  if (p.decision) return { possible, expired: false };
  try {
    const { e, length, upcoming } = bookingContext(s, p.request, now);
    if (e.id !== p.eventTypeId || !e.bookingProposalCount || e.version !== p.linkVersion)
      return { possible, expired: true };
    let passed = true;
    for (const t of p.starts) {
      if (Date.parse(t) <= now + e.minimumBookingNotice * MINUTE) continue;
      passed = false;
      if (upcoming.some((b) => b.start === t)) continue;
      try {
        choose(s, e, now, t, length);
        possible.add(t);
      } catch (error) {
        if (!(error instanceof CalendarError)) throw error;
      }
    }
    return { possible, expired: passed };
  } catch (error) {
    if (!(error instanceof CalendarError)) throw error;
    // Revoked links, exhausted aliases and stale routes cannot be confirmed.
    // A temporarily reached guest limit can still change.
    return { possible, expired: error.status !== 409 };
  }
}
function receipt(s: CalendarState, p: Proposal, now: number): ProposalReceipt {
  const { possible, expired } = remaining(s, p, now);
  const duration = p.request.lengthInMinutes!;
  return {
    receiptId: p.receiptId,
    version: p.version,
    title: p.title,
    ...(p.publicLocation ? { location: p.publicLocation } : {}),
    organizerName: p.organizerName,
    status: p.decision ?? (expired ? "expired" : "pending"),
    reason: p.reason,
    choices: p.starts.map((start) => ({
      start,
      end: iso(Date.parse(start) + duration * MINUTE),
      available: possible.has(start),
    })),
    attendee: p.request.attendee,
    bookingReceiptId: p.bookingUid
      ? s.bookings.find((b) => b.uid === p.bookingUid)?.receiptId
      : undefined,
  };
}
function review(s: CalendarState, p: Proposal, now: number): ProposalReview {
  return {
    ...receipt(s, p, now),
    id: p.id,
    eventTypeId: p.eventTypeId,
    createdAt: p.createdAt,
    ...(p.location ? { location: p.location } : {}),
    notes: p.request.notes,
    topic: p.request.title,
    guests: p.request.guests,
    answers: p.request.bookingFieldsResponses,
  };
}
export function pendingProposals(s: CalendarState, now: number) {
  return s.proposals
    .filter((p) => !p.decision && p.starts.some((t) => Date.parse(t) > now))
    .map((p) => review(s, p, now))
    .filter((r) => r.status === "pending" && r.choices.some((t) => t.available))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
function submit(s: CalendarState, req: Call, owner: boolean) {
  const { now, headers } = req;
  const { starts, ...input } = parse(submitSchema, req.body);
  if (new Set(starts).size !== starts.length) invalid("Choose different times.");
  const key = headers.get("idempotency-key");
  let replay: Proposal["replay"];
  if (key) {
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(key))
      invalid("Use a unique idempotency key between 16 and 128 characters.");
    const digest = createHash("sha256").update(JSON.stringify({ starts, input })).digest("hex");
    const match = s.proposals.find((p) => p.replay?.key === key && p.replay.until > iso(now));
    if (match) {
      if (match.replay?.digest !== digest) conflict("This key belongs to a different proposal.");
      return receipt(s, match, now);
    }
    replay = { key, digest, until: iso(now + 1440 * MINUTE) };
  }
  const data = { ...input, start: starts[0]! };
  const { e, length, upcoming, place } = bookingContext(s, data, now);
  checkVersion(req, e.version);
  if (!e.bookingProposalCount || starts.length > e.bookingProposalCount)
    invalid("Check the number of proposed times for this link.");
  for (const t of starts) {
    if (upcoming.some((b) => b.start === t)) conflict("You already booked this time.");
    choose(s, e, now, t, length);
  }
  if (
    s.proposals.some(
      (p) =>
        p.eventTypeId === e.id &&
        sameAttendee(p.request.attendee, data.attendee) &&
        !p.decision &&
        p.starts.some((t) => Date.parse(t) > now) &&
        !remaining(s, p, now).expired,
    )
  )
    conflict("You already have a pending proposal for this link. Withdraw it first.");
  const proposal: Proposal = {
    id: crypto.randomUUID(),
    receiptId: crypto.randomUUID(),
    eventTypeId: e.id,
    linkVersion: e.version,
    title: e.title,
    organizerName:
      e.organizerName ?? s.teams.find((t) => t.id === e.teamId)?.name ?? s.profile.name,
    request: { ...data, lengthInMinutes: length },
    ...(e.locations?.length
      ? { location: place.value, publicLocation: place.preview ?? place.value }
      : {}),
    starts,
    createdAt: iso(now),
    updatedAt: iso(now),
    version: 1,
    ...(replay ? { replay } : {}),
  };
  s.proposals.push(proposal);
  if (!owner) incomingProposal(s, proposal);
  return receipt(s, proposal, now);
}
function decide(p: Proposal, decision: NonNullable<Proposal["decision"]>, now: number) {
  p.decision = decision;
  p.updatedAt = iso(now);
  p.version++;
}
export function proposalRoutes(s: CalendarState, req: Call, owner: boolean) {
  const { parts, method, now, headers, body, q } = req;
  const [kind, id, op, extra] = parts;
  if (kind === "proposal" && !op) {
    const receiptId = parse(idSchema, headers.get("x-anveio-proposal"));
    const p = requireValue(s.proposals.find((p) => p.receiptId === receiptId));
    checkVersion(req, p.version);
    if (!id && method === "GET") return receipt(s, p, now);
    if (id === "withdraw" && method === "POST") {
      if (p.decision) conflict("This proposal is already closed.");
      decide(p, "withdrawn", now);
      incomingProposal(s, p);
      return receipt(s, p, now);
    }
    return unknown();
  }
  if (kind !== "proposals" || extra) return unknown();
  if (!id && method === "POST") return submit(s, req, owner);
  if (!owner) fail(401, "unauthorized", "Organizer access is required.");
  if (!id && method === "GET") {
    const rows =
      q.get("status") === "open"
        ? pendingProposals(s, now)
        : s.proposals
            .map((p) => review(s, p, now))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return paginate(rows, q, (r) => r.id);
  }
  const p = requireValue(s.proposals.find((p) => p.id === id));
  checkVersion(req, p.version);
  if (!op && method === "GET") return review(s, p, now);
  if (method !== "POST") return unknown();
  if (p.decision) conflict("This proposal is already closed.");
  if (op === "confirm") {
    const { start } = parse(confirmation, body);
    if (!p.starts.includes(start)) invalid("Choose a proposed time.");
    if (!remaining(s, p, now).possible.has(start))
      conflict("This time is no longer available. Refresh the proposal.");
    const [b] = createBookings(s, { ...p.request, start }, now, null, { approval: p });
    p.bookingUid = b!.uid;
    decide(p, "confirmed", now);
    return b;
  }
  if (op === "reject") {
    p.reason = parse(decline, body).reason;
    decide(p, "declined", now);
    return review(s, p, now);
  }
  return unknown();
}
