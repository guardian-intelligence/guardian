import * as v from "valibot";
import { conditionGroup, comparisons, validateGroup } from "./conditions";
import { idSchema, int, line, email, notes, type CalendarState, type EventType } from "./model";
import { conflict, invalid, parse, requireValue } from "./errors";
import { checkVersion, paginate, unknown, type Call } from "./request";
import { iso } from "./time";

export const triggers = {
  newEvent: "When a booking is confirmed",
  bookingRequested: "When a booking is requested",
  beforeEvent: "Before a meeting starts",
  afterEvent: "After a meeting ends",
  rescheduleEvent: "When a meeting is rescheduled",
  eventCancelled: "When a booking is cancelled",
  bookingRejected: "When a booking is declined",
  bookingNoShowUpdated: "When attendance changes",
} as const;
export type Trigger = keyof typeof triggers;
export const actions = {
  email_attendee: "Email attendee",
  email_host: "Email host",
  email_address: "Email another address",
  sms_attendee: "Text attendee",
  whatsapp_attendee: "WhatsApp attendee",
  webhook: "Preview a webhook",
  add_to_contacts: "Save attendee to contacts",
  filter: "Continue only when",
} as const;
export type Action = keyof typeof actions;
export const hookTriggers = [
  "BOOKING_CREATED",
  "SEQUENCE_BOOKING_CREATED",
  "BOOKING_REQUESTED",
  "BOOKING_REJECTED",
  "BOOKING_CANCELLED",
  "BOOKING_RESCHEDULED",
  "BOOKING_NO_SHOW_UPDATED",
  "BOOKING_LOCATION_UPDATED",
  "BOOKING_REASSIGNED",
  "MEETING_STARTED",
  "MEETING_ENDED",
  "OOO_CREATED",
  "CAL_EVENT_REGISTRATION_REQUESTED",
  "CAL_EVENT_REGISTRATION_CONFIRMED",
  "CAL_EVENT_REGISTRATION_WAITLISTED",
  "CAL_EVENT_REGISTRATION_DECLINED",
  "CAL_EVENT_REGISTRATION_CANCELLED",
  "FORM_SUBMITTED",
  "FORM_SUBMITTED_NO_EVENT",
  "ROUTING_FORM_FALLBACK_HIT",
] as const;
export type HookTrigger = (typeof hookTriggers)[number];
// No credentials in subscription URLs or headers. Targets are labels in the
// local outbox and never used for fetch, navigation or embedding.
const target = v.pipe(
  line(2048),
  v.url(),
  v.check((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }, "Use an HTTPS destination without credentials or query parameters."),
);
const webhookSchema = v.strictObject({
  active: v.boolean(),
  subscriberUrl: target,
  triggers: v.pipe(
    v.array(v.picklist(hookTriggers)),
    v.minLength(1),
    v.maxLength(hookTriggers.length),
  ),
  payloadTemplate: v.optional(notes, ""),
});
export type Webhook = v.InferOutput<typeof webhookSchema> & {
  id: string;
  eventTypeId: string | null;
  version: number;
};
const offset = v.strictObject({
  value: int(1, 525600),
  unit: v.picklist(["minute", "hour", "day"]),
});
const order = v.optional(int(1, 20));
const step = v.variant("action", [
  v.strictObject({ action: v.literal("filter"), stepNumber: order, ...conditionGroup }),
  v.strictObject({
    action: v.literal("add_to_contacts"),
    stepNumber: order,
    tagIds: v.optional(v.pipe(v.array(idSchema), v.maxLength(10)), []),
  }),
  v.strictObject({ action: v.literal("webhook"), stepNumber: order, url: target }),
  v.strictObject({
    action: v.picklist([
      "email_attendee",
      "email_host",
      "email_address",
      "sms_attendee",
      "whatsapp_attendee",
    ]),
    stepNumber: order,
    recipient: v.optional(line(254)),
    sender: v.optional(line(100)),
    template: v.optional(
      v.picklist(["reminder", "custom", "rescheduled", "completed", "rating", "cancelled"]),
      "custom",
    ),
    includeCalendarEvent: v.optional(v.boolean(), false),
    skipNoShowAttendees: v.optional(v.boolean(), false),
    message: v.strictObject({
      subject: v.optional(line(240, 0), ""),
      text: v.optional(notes),
      html: v.optional(notes),
    }),
  }),
]);
const workflowSchema = v.strictObject({
  name: line(),
  active: v.optional(v.boolean(), true),
  activation: v.strictObject({
    isActiveOnAllEventTypes: v.boolean(),
    activeOnEventTypeIds: v.optional(v.pipe(v.array(idSchema), v.maxLength(100)), []),
  }),
  trigger: v.strictObject({
    type: v.picklist(Object.keys(triggers) as Trigger[]),
    offset: v.optional(offset),
  }),
  steps: v.pipe(v.array(step), v.minLength(1), v.maxLength(20)),
});
export type Workflow = v.InferOutput<typeof workflowSchema> & { id: string; version: number };
export type Step = Workflow["steps"][number];
export type WorkflowDraft = v.InferInput<typeof workflowSchema>;
export type HookDraft = v.InferInput<typeof webhookSchema>;
export type Delivery = {
  id: string;
  sourceId: string;
  sourceName: string;
  source: "webhook" | "workflow";
  trigger: string;
  bookingUid: string | null;
  action: string;
  target: string;
  subject: string;
  content: string;
  createdAt: string;
  dueAt: string;
  cancelledAt: string | null;
  timed: boolean;
};
export interface AutomationState {
  workflows: Workflow[];
  webhooks: Webhook[];
  outbox: Delivery[];
}
export function activeFor(w: Pick<Workflow, "activation">, id: string) {
  return w.activation.isActiveOnAllEventTypes || w.activation.activeOnEventTypeIds.includes(id);
}
export const bookingFields = {
  "attendee.name": "Attendee name",
  "attendee.email": "Attendee email",
  "attendee.phoneNumber": "Attendee phone",
  topic: "Meeting topic",
  "attendee.timeZone": "Attendee time zone",
  title: "Meeting title",
  host: "Host",
  duration: "Duration in minutes",
  location: "Location",
  status: "Booking status",
  absent: "Marked absent",
};
export function availableFields(events: EventType[]) {
  const fields = new Map(Object.entries(bookingFields));
  for (const e of events) for (const f of e.bookingFields) fields.set("answers." + f.slug, f.label);
  return [...fields.entries()].map(([field, label]) => ({ field, label }));
}
export const timed = (type: Trigger) => type === "beforeEvent" || type === "afterEvent";
function validate(s: CalendarState, w: Workflow) {
  const ids = w.activation.activeOnEventTypeIds;
  if (w.activation.isActiveOnAllEventTypes ? ids.length : !ids.length)
    invalid("Choose all booking links or specific links.");
  if (ids.some((id) => !s.events.some((e) => e.id === id)))
    invalid("Choose an existing booking link.");
  if (timed(w.trigger.type) !== !!w.trigger.offset)
    invalid("Specify an offset only for a timed workflow.");
  if (w.trigger.offset) {
    const { unit, value } = w.trigger.offset;
    if (value * { minute: 1, hour: 60, day: 1440 }[unit] > 525600)
      invalid("Choose an offset up to a year.");
  }
  if (w.steps.at(-1)?.action === "filter") invalid("Add an action after the condition.");
  const fields = new Set(
    availableFields(s.events.filter((e) => activeFor(w, e.id))).map((f) => f.field),
  );
  w.steps.forEach((step, index) => {
    if (step.stepNumber !== undefined && step.stepNumber !== index + 1)
      invalid("Steps must be in sequence.");
    step.stepNumber = index + 1;
    if (step.action === "filter") validateGroup(step, fields);
    if (step.action === "add_to_contacts") {
      if (w.trigger.offset) invalid("Saving a contact requires an immediate trigger.");
      if (step.tagIds.some((id) => !s.contactTags.some((t) => t.id === id)))
        invalid("Select existing contact tags.");
    }
    if ("message" in step) {
      if (step.action === "email_address") parse(email, step.recipient);
      if (!step.message.text && !step.message.html) invalid("Enter a message.");
    }
  });
}
export const deliveryStatus = (d: Delivery, now: number) =>
  d.cancelledAt ? "cancelled" : d.dueAt > iso(now) ? "scheduled" : "preview";
function cancelOutstanding(s: CalendarState, id: string, now: number) {
  for (const item of s.outbox)
    if (item.sourceId === id && deliveryStatus(item, now) === "scheduled")
      item.cancelledAt = iso(now);
}
export function retireLink(s: CalendarState, eventId: string, now: number) {
  for (const hook of s.webhooks)
    if (hook.eventTypeId === eventId) cancelOutstanding(s, hook.id, now);
  s.webhooks = s.webhooks.filter((h) => h.eventTypeId !== eventId);
  for (const w of s.workflows) {
    const existing = w.activation.activeOnEventTypeIds;
    if (existing.includes(eventId)) {
      w.activation.activeOnEventTypeIds = existing.filter((id) => id !== eventId);
      if (!w.activation.activeOnEventTypeIds.length) {
        w.active = false;
        cancelOutstanding(s, w.id, now);
      }
      w.version++;
    }
  }
}
export function automationRoutes(s: CalendarState, req: Call): unknown {
  const { method, parts, q, now, body } = req;
  const [kind, id, op, sub, extra] = parts;
  const get = method === "GET",
    create = method === "POST",
    edit = method === "PATCH",
    remove = method === "DELETE";
  if (kind === "outbox" && !id && get) {
    const rows = s.outbox
      .filter(
        (row) =>
          (!q.get("status") || deliveryStatus(row, now) === q.get("status")) &&
          (!q.has("sourceId") || q.get("sourceId") === row.sourceId),
      )
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) ||
          b.dueAt.localeCompare(a.dueAt) ||
          a.id.localeCompare(b.id),
      );
    return paginate(
      rows.map((r) => ({ ...r, status: deliveryStatus(r, now) })),
      q,
      (d) => d.id,
    );
  }
  if (kind === "workflows" && !sub) {
    if (!id && get)
      return s.workflows.filter(
        (w) => !q.has("eventTypeId") || activeFor(w, q.get("eventTypeId")!),
      );
    const saved = id ? requireValue(s.workflows.find((w) => w.id === id)) : undefined;
    if (op === "condition-fields" && get && saved)
      return {
        fields: availableFields(s.events.filter((e) => activeFor(saved, e.id))),
        operators: comparisons,
      };
    if (op) return unknown();
    if (saved) {
      checkVersion(req, saved.version);
      if (get) return saved;
      if (remove) {
        cancelOutstanding(s, saved.id, now);
        s.workflows = s.workflows.filter((w) => w !== saved);
        return { id };
      }
    }
    if ((create && !saved) || (edit && saved)) {
      const { version: _v, id: _i, ...previous } = saved ?? { version: 0, id: "" };
      const row = {
        ...parse(workflowSchema, { ...previous, ...body }),
        id: id ?? crypto.randomUUID(),
        version: (saved?.version ?? 0) + 1,
      };
      validate(s, row);
      if (saved) {
        cancelOutstanding(s, saved.id, now);
        Object.assign(saved, row);
      } else s.workflows.push(row);
      return row;
    }
    return unknown();
  }
  const scoped = kind === "event-types" && op === "webhooks";
  if (kind === "webhooks" || scoped) {
    const eventId = scoped ? requireValue(s.events.find((e) => e.id === id)).id : null;
    const rows = s.webhooks.filter((h) => h.eventTypeId === eventId);
    const key = scoped ? sub : id;
    const saved = key ? requireValue(rows.find((h) => h.id === key)) : undefined;
    if (!scoped && op === "deliveries" && saved && get && parts.length === 3) {
      const rows = s.outbox
        .filter((d) => d.sourceId === saved.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      return paginate(
        rows.map((d) => ({
          id: d.id,
          trigger: d.trigger,
          createdAt: d.createdAt,
          dueAt: d.dueAt,
          status: deliveryStatus(d, now),
          attempts: 0,
        })),
        q,
        (d) => d.id,
      );
    }
    if (scoped ? !!extra : !!op) return unknown();
    if (saved) checkVersion(req, saved.version);
    if (get) return saved ?? rows;
    if (remove && (saved || scoped)) {
      const deleted = saved ? [saved] : rows;
      for (const h of deleted) cancelOutstanding(s, h.id, now);
      s.webhooks = s.webhooks.filter((h) => !deleted.includes(h));
      return { deleted: deleted.length };
    }
    if ((!saved && create) || (saved && edit)) {
      const {
        id: _i,
        version: _v,
        eventTypeId: _e,
        ...previous
      } = saved ?? { id: "", version: 0, eventTypeId: null };
      const config = parse(webhookSchema, { ...previous, ...body });
      if (new Set(config.triggers).size !== config.triggers.length)
        invalid("Choose distinct triggers.");
      if (
        scoped &&
        config.triggers.some((t) => !t.startsWith("BOOKING_") && !t.startsWith("MEETING_"))
      )
        invalid("Choose booking or meeting signals for this link.");
      if (
        rows.some(
          (h) =>
            h !== saved &&
            h.subscriberUrl === config.subscriberUrl &&
            h.triggers.some((t) => config.triggers.includes(t)),
        )
      )
        conflict("This destination already receives one of these triggers.");
      const row = {
        ...config,
        eventTypeId: eventId,
        id: key ?? crypto.randomUUID(),
        version: (saved?.version ?? 0) + 1,
      };
      if (saved) {
        cancelOutstanding(s, saved.id, now);
        Object.assign(saved, row);
      } else s.webhooks.push(row);
      return row;
    }
  }
  return unknown();
}
