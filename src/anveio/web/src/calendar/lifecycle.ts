// Booking mutations, contact updates, and delivery previews commit together.
// This module has no mail client, queue worker, timer or network transport.
import { clipText } from "./clipText";
import { saveAttendee } from "./contacts";
import { matches, type Answers } from "./conditions";
import type { Booking, CalendarState } from "./model";
import { iso, MINUTE, rangeLabel } from "./time";
import {
  activeFor,
  deliveryStatus,
  type Delivery,
  type HookTrigger,
  type Trigger,
  type Workflow,
} from "./workflows";

function render(text: string, fields: Answers) {
  return clipText(
    text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) =>
      Object.hasOwn(fields, key) ? String(fields[key]) : "",
    ),
    8000,
  );
}
function queue(
  s: CalendarState,
  now: number,
  preview: Omit<Delivery, "id" | "createdAt" | "cancelledAt">,
) {
  s.outbox.push({ ...preview, id: crypto.randomUUID(), createdAt: iso(now), cancelledAt: null });
}
export function signal(
  s: CalendarState,
  trigger: HookTrigger,
  fields: Answers,
  now: number,
  booking?: Booking,
  at?: string,
  payload?: Record<string, unknown>,
) {
  for (const hook of s.webhooks) {
    if (
      !hook.active ||
      !hook.triggers.includes(trigger) ||
      (hook.eventTypeId && hook.eventTypeId !== booking?.eventTypeId)
    )
      continue;
    queue(s, now, {
      sourceId: hook.id,
      source: "webhook",
      sourceName: hook.subscriberUrl,
      action: "webhook",
      trigger,
      bookingUid: booking?.uid ?? null,
      target: hook.subscriberUrl,
      subject: trigger,
      content: hook.payloadTemplate
        ? render(hook.payloadTemplate, { ...fields, trigger })
        : JSON.stringify(
            {
              trigger,
              payload:
                payload ??
                (booking?.sequenceBooking
                  ? { ...fields, sequenceBooking: booking.sequenceBooking }
                  : fields),
            },
            null,
            2,
          ),
      dueAt: at ?? iso(now),
      timed: !!at,
    });
  }
}
function values(b: Booking): Answers {
  const fields: Answers = {
    uid: b.uid,
    title: b.title,
    host: b.hostNames.join(", "),
    start: b.start,
    end: b.end,
    time: rangeLabel(b.start, b.end, b.attendee.timeZone),
    duration: b.lengthInMinutes,
    location: b.status === "accepted" ? b.location : "",
    status: b.status,
    absent: b.absent,
    hostAbsent: b.hostAbsent ?? false,
    absentGuestCount: b.absentGuests?.length ?? 0,
    "attendee.name": b.attendee.name,
    "attendee.email": b.attendee.email,
    "attendee.phoneNumber": b.attendee.phoneNumber ?? "",
    topic: b.topic ?? "",
    "attendee.timeZone": b.attendee.timeZone,
  };
  for (const [slug, value] of Object.entries(b.bookingFieldsResponses))
    fields["answers." + slug] = value;
  return fields;
}
function run(s: CalendarState, w: Workflow, b: Booking, fields: Answers, now: number) {
  let due = now;
  const { type, offset } = w.trigger;
  if (offset) {
    const delta = offset.value * { minute: 1, hour: 60, day: 1440 }[offset.unit] * MINUTE;
    due = type === "beforeEvent" ? Date.parse(b.start) - delta : Date.parse(b.end) + delta;
    if (due < now) return;
  }
  for (const step of w.steps) {
    if (step.action === "filter") {
      if (!matches(step, fields)) return;
      continue;
    }
    let target: string,
      subject = "",
      content = "";
    if (step.action === "add_to_contacts") {
      const person = saveAttendee(s, b.attendee, step.tagIds, now);
      target = person.name || b.attendee.email;
      subject = "Contact saved locally";
    } else if (step.action === "webhook") {
      target = step.url;
      content = JSON.stringify(fields, null, 2);
    } else {
      if (step.skipNoShowAttendees && b.absent) continue;
      if (step.action === "email_attendee" && !b.attendee.email) continue;
      target =
        step.action === "email_address"
          ? step.recipient!
          : step.action === "email_host"
            ? b.hostNames.join(", ")
            : step.action === "email_attendee"
              ? b.attendee.email
              : (b.attendee.phoneNumber ?? "No phone on file");
      subject = render(step.message.subject, fields);
      content = render(step.message.text ?? step.message.html ?? "", fields);
    }
    queue(s, now, {
      sourceId: w.id,
      source: "workflow",
      sourceName: w.name,
      action: step.action,
      target,
      subject,
      content,
      trigger: type,
      bookingUid: b.uid,
      dueAt: iso(due),
      timed: !!offset,
    });
  }
}
const signals: Record<string, [HookTrigger, Trigger?]> = {
  accepted: ["BOOKING_CREATED", "newEvent"],
  confirm: ["BOOKING_CREATED", "newEvent"],
  pending: ["BOOKING_REQUESTED", "bookingRequested"],
  cancel: ["BOOKING_CANCELLED", "eventCancelled"],
  "request-reschedule": ["BOOKING_CANCELLED", "eventCancelled"],
  reschedule: ["BOOKING_RESCHEDULED", "rescheduleEvent"],
  decline: ["BOOKING_REJECTED", "bookingRejected"],
  absent: ["BOOKING_NO_SHOW_UPDATED", "bookingNoShowUpdated"],
  attended: ["BOOKING_NO_SHOW_UPDATED", "bookingNoShowUpdated"],
  location: ["BOOKING_LOCATION_UPDATED"],
  reassign: ["BOOKING_REASSIGNED"],
};
export function bookingChanged(s: CalendarState, b: Booking, action: string, now: number) {
  const cue = signals[action];
  if (!cue) return;
  const [hook, trigger] = cue;
  const fields = values(b);
  // Preserve due previews as history. Invalidate only undelivered future work.
  for (const row of s.outbox)
    if (row.bookingUid === b.uid && row.timed && deliveryStatus(row, now) === "scheduled")
      row.cancelledAt = iso(now);
  signal(s, hook, fields, now, b);
  if (b.status === "accepted") {
    if (b.start > iso(now)) signal(s, "MEETING_STARTED", fields, now, b, b.start);
    if (b.end > iso(now)) signal(s, "MEETING_ENDED", fields, now, b, b.end);
  }
  for (const w of s.workflows) {
    if (!w.active || !activeFor(w, b.eventTypeId)) continue;
    if (w.trigger.type === trigger || (b.status === "accepted" && w.trigger.offset))
      run(s, w, b, fields, now);
  }
}
