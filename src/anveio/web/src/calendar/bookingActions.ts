import * as v from "valibot";
import { primaryId } from "./calendarModel";
import { fail, invalid } from "./errors";
import { email, idSchema, line, zoneSchema, type Booking, type CalendarState } from "./model";
import { iso, MINUTE } from "./time";

const guestSchema = v.strictObject({
  email,
  name: v.optional(line()),
  timeZone: v.optional(zoneSchema),
  phoneNumber: v.optional(line(40)),
  language: v.optional(line(24)),
});
export type AdditionalGuest = v.InferOutput<typeof guestSchema>;
const additions = v.strictObject({
  guests: v.optional(v.pipe(v.array(v.union([email, guestSchema])), v.maxLength(100)), []),
  contactIds: v.optional(v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(100))),
  contactTagIds: v.optional(v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(20))),
});

export function addGuests(
  s: CalendarState,
  b: Booking,
  body: Record<string, unknown>,
  now: number,
) {
  if (b.seatUid || s.events.find((e) => e.id === b.eventTypeId)?.seats)
    fail(400, "seated", "Book a separate seat for each person.");
  if (b.history.filter((h) => h.action === "guests" && h.at > iso(now - MINUTE)).length >= 5)
    fail(429, "rate_limit", "Wait a minute before adding more guests.");
  const parsed = v.safeParse(additions, body);
  if (!parsed.success) fail(400, "invalid", "Check guest emails, contact IDs and tag IDs.");
  const { guests, contactIds = [], contactTagIds = [] } = parsed.output;
  const ids = new Set(contactIds);
  const tags = new Set(contactTagIds);
  if (
    s.contactTags.filter((t) => tags.has(t.id)).length !== tags.size ||
    s.contacts.filter((c) => ids.has(c.id)).length !== ids.size
  )
    fail(400, "invalid", "Choose contacts and tags from this workspace.");
  const added = new Map<string, AdditionalGuest>();
  const include = (guest: AdditionalGuest) => {
    if (guest.email === b.attendee.email || b.guests.includes(guest.email)) return;
    if (!added.has(guest.email)) added.set(guest.email, guest);
  };
  for (const guest of guests) include(typeof guest === "string" ? { email: guest } : guest);
  for (const c of s.contacts) {
    if (!(ids.has(c.id) || c.tagIds.some((t) => tags.has(t)))) continue;
    if (!c.email) fail(400, "invalid", "Each selected contact needs an email address.");
    include({ email: c.email, ...(c.name ? { name: c.name } : {}) });
  }
  if (!added.size) invalid("Choose at least one new guest.");
  if (added.size > 10 || added.size + b.guests.length > 30)
    fail(
      400,
      "limit",
      "Add up to 10 new guests at a time and 30 per booking. No guests were added.",
    );
  b.guests.push(...added.keys());
  b.guestProfiles = [...(b.guestProfiles ?? []), ...added.values()];
}

export function references(s: CalendarState, b: Booking) {
  const destinationCalendarId =
    s.calendarAssignments.find((link) => link.id === b.uid)?.sourceId ?? primaryId;
  if (destinationCalendarId === "none") return [];
  return [
    { type: "anveio_calendar", eventUid: b.uid + "@anveio.com", destinationCalendarId, id: b.uid },
  ];
}

const attendanceRequest = v.strictObject({
  host: v.optional(v.boolean()),
  absent: v.optional(v.boolean()),
  attendees: v.optional(
    v.pipe(
      v.array(v.strictObject({ email, absent: v.boolean() })),
      v.minLength(1),
      v.maxLength(31),
    ),
  ),
});
export function attendance(b: Booking, body: unknown) {
  const result = v.safeParse(attendanceRequest, body);
  if (!result.success) invalid("Choose the host or attendees and mark whether each was absent.");
  const { host, attendees, absent } = result.output;
  if (host === undefined && !attendees && absent === undefined)
    invalid("Choose at least one person.");
  if (attendees && absent !== undefined && b.attendee.email)
    invalid("Use the attendee list or the primary guest flag.");
  const absentGuests = new Set(b.absentGuests);
  const marked = new Set<string>();
  let primary = absent ?? b.absent;
  for (const item of attendees ?? []) {
    if (marked.has(item.email)) invalid("Choose each attendee once.");
    marked.add(item.email);
    if (item.email === b.attendee.email) primary = item.absent;
    else if (!b.guests.includes(item.email)) invalid("Choose existing attendees only.");
    else if (item.absent) absentGuests.add(item.email);
    else absentGuests.delete(item.email);
  }
  b.absent = primary;
  b.absentGuests = [...absentGuests];
  if (host !== undefined) b.hostAbsent = host;
  return host;
}
