import {
  systemNames,
  type BookInput,
  type DefaultKey,
  type DefaultQuestion,
  type EventType,
  type Listing,
} from "./model";
import { invalid } from "./errors";
import { checkEmailRules, validateEmailRules } from "./questions";

type Fields = Pick<EventType, "systemFields" | "allowGuests">;
export type DefaultMap = Record<DefaultKey, DefaultQuestion>;
const preset: DefaultMap = {
  name: { field: "name", label: "Your name", variant: "fullName" },
  email: { field: "email", label: "Email address", required: true, hidden: false },
  attendeePhoneNumber: {
    field: "attendeePhoneNumber",
    label: "Phone number",
    hidden: true,
    required: false,
  },
  location: { field: "location", label: "Location" },
  title: { field: "title", label: "Meeting topic", hidden: true, required: false },
  notes: {
    field: "notes",
    label: "Additional notes",
    placeholder: "Anything that will help us prepare?",
    hidden: false,
    required: false,
  },
  guests: { field: "guests", label: "Guests", hidden: false, required: false },
  rescheduleReason: {
    field: "rescheduleReason",
    label: "Reason for rescheduling",
    hidden: false,
    required: false,
  },
};
export function defaultMap(e: Fields): DefaultMap {
  const rows = {} as DefaultMap;
  for (const k of systemNames) {
    const current = e.systemFields?.find((x) => x.field === k);
    rows[k] = { ...preset[k], ...current, slug: k };
  }
  if (!e.allowGuests) rows.guests = { ...rows.guests, hidden: true, required: false };
  return rows;
}

export function publicDefaults(e: Fields) {
  return Object.values(defaultMap(e))
    .filter((x) => !x.hidden)
    .map(({ excludeEmails: _ex, requireEmails: _in, ...field }) => field);
}
export function visitorMap(e: Pick<Listing, "systemFields" | "allowGuests">) {
  const map = defaultMap(e);
  // A public listing omits hidden rows and private email rules.
  if (e.systemFields)
    for (const k of systemNames)
      if (!e.systemFields.some((x) => x.field === k)) map[k].hidden = true;
  return map;
}

export function validateDefaults(e: Fields) {
  const seen = new Set<string>();
  for (const q of e.systemFields ?? []) {
    if ((q.slug && q.slug !== q.field) || seen.has(q.field))
      invalid("Each default question needs its original identifier and may appear only once.");
    seen.add(q.field);
    if (q.field !== "email" && (q.requireEmails || q.excludeEmails))
      invalid("Only the email question can restrict email addresses.");
    if (q.field === "email") validateEmailRules(q);
    if ((q.field === "name" || q.field === "location") && (q.hidden != null || q.required != null))
      invalid("Name and location have fixed visibility.");
    if (
      q.field !== "name" &&
      [
        q.variant,
        q.firstNameLabel,
        q.lastNameLabel,
        q.firstNamePlaceholder,
        q.lastNamePlaceholder,
        q.lastNameRequired,
      ].some((x) => x !== undefined)
    )
      invalid("Choose a name format on the name question.");
    if (q.field === "location" && (q.disableOnPrefill != null || q.placeholder != null))
      invalid("Only the label can change for location.");
    if (q.field === "guests" && !e.allowGuests && q.required)
      invalid("Allow extra guests before requiring them.");
  }
  const map = defaultMap(e);
  if (Object.values(map).some((q) => q.required && q.hidden))
    invalid("A required question must be visible.");
  if (!map.email.required && !map.attendeePhoneNumber.required)
    invalid("Require an email address or a phone number.");
}
function validatePresence(row: DefaultQuestion, filled: boolean) {
  if (filled && row.hidden) invalid("The booking form changed. Refresh the page and try again.");
  if (!filled && row.required) invalid("Fill in “" + row.label + "”.");
}
export const internationalPhone = (v: string) =>
  /^\+[1-9][\d .()-]{5,31}$/.test(v) && /^\d{6,15}$/.test(v.replace(/\D/g, ""));
export const digits = (value: string | null | undefined) => value?.replace(/\D/g, "");
export function sameAttendee(a: BookInput["attendee"], b: BookInput["attendee"]) {
  return (
    (!!a.email && a.email === b.email) ||
    (!!a.phoneNumber && digits(a.phoneNumber) === digits(b.phoneNumber) && (!a.email || !b.email))
  );
}
export function checkDefaults(e: Fields, data: BookInput) {
  const rows = defaultMap(e);
  const { name, email, phoneNumber } = data.attendee;
  if (rows.name.variant === "splitName" && rows.name.lastNameRequired && !/\S\s+\S/.test(name))
    invalid("Enter both a first and last name.");
  validatePresence(rows.email, !!email);
  if (email) checkEmailRules(rows.email, email);
  validatePresence(rows.attendeePhoneNumber, !!phoneNumber);
  if (phoneNumber && !internationalPhone(phoneNumber))
    invalid("Enter a phone number with the country code, starting with +.");
  validatePresence(rows.guests, !!data.guests.length);
  validatePresence(rows.title, !!data.title);
  validatePresence(rows.notes, !!data.notes);
}
export function checkReason(e: Fields, reason: string) {
  validatePresence(defaultMap(e).rescheduleReason, !!reason);
}

// Collect the union once. Each step receives just the answers visible on its own link.
export function sequenceDefaults(links: Fields[]) {
  const common = new Map<DefaultKey, DefaultQuestion>();
  for (const e of links)
    for (const row of publicDefaults(e)) {
      const old = common.get(row.field);
      if (!old) {
        common.set(row.field, row);
        continue;
      }
      if (row.field === "name" && row.variant === "splitName") {
        common.set(row.field, {
          ...row,
          lastNameRequired: !!(old.lastNameRequired || row.lastNameRequired),
        });
      } else if (row.required && !old.required) common.set(row.field, row);
    }
  return { systemFields: [...common.values()], allowGuests: common.has("guests") };
}
