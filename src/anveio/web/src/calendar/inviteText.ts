import { clipText } from "./clipText";
import * as v from "valibot";
import { type BookInput, type Booking, type CalendarState, type EventType } from "./model";
import { clock, dateIn, dayLabel, iso } from "./time";
import { invalid, parse } from "./errors";
import { checkVersion, type Call } from "./request";
import { primaryId } from "./calendarModel";

const rule = v.strictObject({
  mode: v.picklist(["inherit", "standard", "custom"]),
  template: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(5000)), ""),
});
const schema = v.strictObject({ host: rule, guest: rule });
export const inviteTextPatch = v.strictObject({ host: v.optional(rule), guest: v.optional(rule) });
export type InviteText = v.InferOutput<typeof schema>;
export const defaults = (): InviteText => ({
  host: { mode: "inherit", template: "" },
  guest: { mode: "inherit", template: "" },
});
export type LinkChange = {
  id: string;
  eventTypeId: string;
  action: string;
  changed: string[];
  at: string;
  version: number;
};
export interface InviteState {
  inviteRules: (InviteText & { id: string; version?: number })[];
  linkChanges: LinkChange[];
}
export function changeLog(
  s: CalendarState,
  e: EventType,
  now: number,
  action: string,
  changed: string[],
) {
  s.linkChanges.push({
    id: crypto.randomUUID(),
    eventTypeId: e.id,
    action,
    changed,
    at: iso(now),
    version: e.version,
  });
}
export function inviteTextFor(s: Pick<InviteState, "inviteRules">, id: string): InviteText {
  const row = s.inviteRules.find((x) => x.id === id);
  return row ? { host: row.host, guest: row.guest } : defaults();
}
export function saveInviteText(
  s: CalendarState,
  e: EventType,
  now: number,
  value: unknown,
  updated = false,
) {
  const previous = inviteTextFor(s, e.id);
  const config = templates(previous, value, false);
  const changed = (["host", "guest"] as const).filter(
    (k) => JSON.stringify(config[k]) !== JSON.stringify(previous[k]),
  );
  if (changed.length) {
    s.inviteRules = [...s.inviteRules.filter((x) => x.id !== e.id), { id: e.id, ...config }];
    if (!updated) e.version++;
    changeLog(s, e, now, "calendar_invites", changed);
  }
  return config;
}

const sensitive = /\{(?:manage[_ ]link|reschedule[_ ]url|cancel[_ ]url)\}/i;
function plain(value: string) {
  return value
    .replace(/<[^<>]*>/g, "")
    .replaceAll("\0", "")
    .trim();
}
function templates(previous: InviteText, value: unknown, org: boolean) {
  const input = parse(inviteTextPatch, value);
  const config = parse(schema, { ...previous, ...input });
  for (const entry of [config.host, config.guest]) {
    if (org && entry.mode === "standard")
      invalid("Use inherit or custom for the workspace default.");
    if (entry.mode !== "custom") entry.template = "";
    else {
      if (!entry.template) invalid("Enter a custom calendar description.");
      entry.template = plain(entry.template);
      if (!entry.template) entry.mode = "inherit";
      if (sensitive.test(entry.template))
        invalid("Keep the private management link out of calendar exports.");
    }
  }
  return config;
}

export const orgTemplate = "workspace";
export function workspaceTemplates(s: CalendarState, req: Call) {
  const previous = inviteTextFor(s, orgTemplate);
  const version = s.inviteRules.find((x) => x.id === orgTemplate)?.version ?? 0;
  if (req.method === "GET") return { ...previous, version };
  checkVersion(req, version);
  const config = templates(previous, req.body, true);
  s.inviteRules = s.inviteRules.filter((x) => x.id !== orgTemplate);
  s.inviteRules.push({ id: orgTemplate, ...config, version: version + 1 });
  return { ...config, version: version + 1 };
}

export function validateCalendarSettings(
  s: CalendarState,
  e: Pick<
    EventType,
    | "destinationCalendar"
    | "privateNoteTemplate"
    | "privateNoteEnabled"
    | "customName"
    | "defaultGuests"
  >,
) {
  const id = e.destinationCalendar?.externalId;
  if (
    id &&
    id !== "none" &&
    id !== primaryId &&
    !s.calendarSources.some((c) => c.id === id && !c.snapshot)
  )
    invalid("Select a writable Anveio calendar.");
  if (e.defaultGuests && new Set(e.defaultGuests).size !== e.defaultGuests.length)
    invalid("List each default guest only once.");
  if (e.privateNoteEnabled && !e.privateNoteTemplate) invalid("Enter a private note template.");
  if (sensitive.test(e.customName) || sensitive.test(e.privateNoteTemplate))
    invalid("Keep the private management link out of calendar exports.");
}
export function snapshotPolicy(
  e: EventType,
  data: BookInput,
): NonNullable<Booking["calendarPolicy"]> {
  const {
    customName,
    hideCalendarNotes,
    hideCalendarAnswers,
    hideCalendarEventDetails,
    hideOrganizerEmail,
    privateNoteMode,
    privateNoteEnabled,
    privateNoteTemplate,
  } = e;
  const people = new Set([data.attendee.email, ...data.guests]);
  return {
    customName,
    hideCalendarNotes,
    hideCalendarAnswers,
    hideCalendarEventDetails,
    hideOrganizerEmail,
    privateNoteMode,
    privateNoteEnabled,
    privateNoteTemplate,
    defaultGuests: e.seats ? [] : (e.defaultGuests ?? []).filter((email) => !people.has(email)),
    fieldLabels: Object.fromEntries(e.bookingFields.map((q) => [q.slug, q.label])),
    hiddenFields: e.bookingFields.filter((q) => q.hidden).map((q) => q.slug),
  };
}

export type Audience = "host" | "guest";
const keyFor = (token: string) => token.trim().replaceAll(" ", "_").toUpperCase();
export const personalize = (text: string, values: Record<string, string>) =>
  clipText(
    text.replace(/\{([^{}\r\n]{1,200})\}/g, (original: string, key: string) => {
      const id = keyFor(key);
      return Object.hasOwn(values, id) ? values[id]! : original;
    }),
    8000,
  );

function valuesFor(b: Booking, role: Audience, privateNote = false) {
  const zone = role === "guest" ? b.attendee.timeZone : b.timeZone;
  const [first, ...last] = b.attendee.name.split(/\s+/);
  const host = b.hostNames[0] ?? b.organizerName;
  const location = role === "guest" && b.status !== "accepted" ? "" : b.location;
  const policy = b.calendarPolicy;
  const guests = b.guests.filter((g) => role === "host" || !policy?.defaultGuests.includes(g));
  const values: Record<string, string> = {
    LOCATION: location,
    MEETING_LOCATION: location,
    LINK_TITLE: b.title,
    EVENT_TYPE_TITLE: b.title,
    BOOKING_TITLE: b.title,
    HOST: host,
    HOST_NAME: host,
    ORGANISER: b.organizerName,
    ORGANIZER_NAME: b.organizerName,
    HOSTS: b.hostNames.join(", "),
    ORGANIZER_FIRST_NAME: b.organizerName.split(/\s+/)[0]!,
    "HOST/ATTENDEE": host + " / " + b.attendee.name,
    ATTENDEE: b.attendee.name,
    ATTENDEE_NAME: b.attendee.name,
    USER: b.attendee.name,
    SCHEDULER: b.attendee.name,
    NAME: b.attendee.name,
    TITLE: privateNote || !policy?.hideCalendarAnswers ? (b.topic ?? "") : "",
    EMAIL: b.attendee.email,
    SCHEDULER_FIRST_NAME: first!,
    SCHEDULER_LAST_NAME: last.join(" "),
    ATTENDEE_FIRST_NAME: first!,
    ATTENDEE_LAST_NAME: last.join(" "),
    ATTENDEE_EMAIL: b.attendee.email,
    ATTENDEE_TIMEZONE: b.attendee.timeZone,
    ATTENDEES_WITH_EMAILS: [
      b.attendee.email ? b.attendee.name + " (" + b.attendee.email + ")" : b.attendee.name,
      ...guests,
    ].join("\n"),
    ATTENDEEPHONENUMBER: b.attendee.phoneNumber ?? "",
    GUESTS: guests.join(", "),
    ORGANIZER_EMAIL: "",
    HOSTS_WITH_EMAILS: b.hostNames.join("\n"),
    ORGANIZER_TIMEZONE: b.timeZone,
    EVENT_DURATION: b.lengthInMinutes + " min",
    EVENT_DATE: dayLabel(dateIn(b.start, zone), "full"),
    EVENT_TIME: clock(b.start, zone, false, true),
    EVENT_END_TIME: clock(b.end, zone, false, true),
    NOTES: privateNote || !policy?.hideCalendarNotes ? b.notes : "",
    RESCHEDULEREASON: "",
  };
  values.ORGANISER_FIRST_NAME = values.ORGANIZER_FIRST_NAME!;
  for (const [key, value] of Object.entries(b.bookingFieldsResponses)) {
    const answer =
      (!privateNote && policy?.hideCalendarAnswers) ||
      (role === "guest" && policy?.hiddenFields.includes(key))
        ? ""
        : String(value);
    for (const token of [keyFor(key), keyFor(key).replaceAll("-", "_")]) {
      if (!Object.hasOwn(values, token)) values[token] = answer;
    }
    const label = policy?.fieldLabels[key];
    if (label && !Object.hasOwn(values, keyFor(label))) values[keyFor(label)] = answer;
  }
  return values;
}
export function calendarTitle(b: Booking, role: Audience) {
  const template = b.calendarPolicy?.customName;
  return template
    ? clipText(
        personalize(template, valuesFor(b, role))
          .replace(/[\r\n]+/g, " ")
          .trim(),
        500,
      ) || b.title
    : b.title;
}

export function hostReminder(b: Booking) {
  const policy = b.calendarPolicy;
  return policy?.privateNoteEnabled
    ? personalize(policy.privateNoteTemplate, valuesFor(b, "host", true))
    : "";
}

export function calendarDescription(
  s: Pick<InviteState, "inviteRules">,
  b: Booking,
  role: Audience,
) {
  const custom = inviteTextFor(s, b.eventTypeId)[role];
  const template = custom.mode === "inherit" ? inviteTextFor(s, orgTemplate)[role] : custom;
  if (template.mode === "custom") {
    const values = valuesFor(b, role);
    if (!Object.hasOwn(b.bookingFieldsResponses, "booking_title"))
      values.BOOKING_TITLE = calendarTitle(b, role);
    return personalize(template.template, values);
  }
  const policy = b.calendarPolicy;
  const answers = policy?.hideCalendarAnswers
    ? []
    : Object.entries(b.bookingFieldsResponses).flatMap(([slug, value]) => {
        if (role === "guest" && policy?.hiddenFields.includes(slug)) return [];
        return [(policy?.fieldLabels[slug] ?? slug) + " · " + String(value)];
      });
  return clipText(
    [
      b.description,
      policy?.hideCalendarAnswers ? "" : b.topic,
      policy?.hideCalendarNotes ? "" : b.notes,
      ...answers,
    ]
      .filter(Boolean)
      .join("\n\n"),
    8000,
  );
}
