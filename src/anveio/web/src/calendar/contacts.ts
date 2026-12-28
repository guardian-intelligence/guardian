import { clipText } from "./clipText";
import * as v from "valibot";
import { email, idSchema, line, notes, type CalendarState } from "./model";
import { checkVersion, paginate, queryArray, unknown, type Call } from "./request";
import { conflict, invalid, parse, requireValue } from "./errors";
import { digits } from "./defaultQuestions";
import { iso } from "./time";

const contactSchema = v.strictObject({
  name: v.optional(line(80, 0), ""),
  email: v.optional(v.nullable(email), null),
  phone: v.optional(v.nullable(v.pipe(line(32), v.regex(/^\+?[0-9 ().-]{5,32}$/))), null),
  isFavorite: v.optional(v.boolean(), false),
  note: v.optional(v.nullable(notes), null),
});
const tagSchema = v.strictObject({
  name: line(50),
  color: v.optional(v.pipe(line(7), v.regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)), "#08785e"),
});
export type Contact = v.InferOutput<typeof contactSchema> & {
  id: string;
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
  version: number;
};
export type ContactTag = v.InferOutput<typeof tagSchema> & { id: string };
export interface AddressBook {
  contacts: Contact[];
  contactTags: ContactTag[];
  dismissed: { id: string; email: string }[];
}
export type Suggestion = { email: string; name: string; lastMet: string | null; meetings: number };
export function saveContact(
  s: CalendarState,
  raw: Record<string, unknown>,
  now: number,
  existing?: Contact,
) {
  const { tagIds, ...fields } = raw;
  const tags = parse(v.pipe(v.array(idSchema), v.maxLength(50)), tagIds ?? existing?.tagIds ?? []);
  if (tags.some((id) => !s.contactTags.some((t) => t.id === id)))
    invalid("Choose an existing contact tag.");
  const data = parse(contactSchema, {
    ...(existing
      ? {
          name: existing.name,
          email: existing.email,
          phone: existing.phone,
          note: existing.note,
          isFavorite: existing.isFavorite,
        }
      : {}),
    ...fields,
  });
  if (!data.email && !data.phone) invalid("Add an email address or phone number.");
  if (
    s.contacts.some(
      (c) =>
        c.id !== existing?.id &&
        ((data.email && c.email === data.email) ||
          (data.phone && digits(c.phone) === digits(data.phone))),
    )
  )
    conflict("This contact is already saved.");
  const row = {
    ...data,
    id: existing?.id ?? crypto.randomUUID(),
    tagIds: [...new Set(tags)],
    createdAt: existing?.createdAt ?? iso(now),
    updatedAt: iso(now),
    version: (existing?.version ?? 0) + 1,
  };
  if (existing) Object.assign(existing, row);
  else s.contacts.push(row);
  return row;
}
// A booking can supply suggestions. Only a deliberate save or an enabled
// local workflow creates an address book entry.
export function saveAttendee(
  s: CalendarState,
  attendee: { name: string; email: string; phoneNumber?: string | undefined },
  tagIds: string[],
  now: number,
) {
  const person =
    s.contacts.find((c) =>
      attendee.email
        ? c.email === attendee.email
        : !!c.phone && digits(c.phone) === digits(attendee.phoneNumber),
    ) ??
    saveContact(
      s,
      {
        name: clipText(attendee.name, 80),
        ...(attendee.email ? { email: attendee.email } : { phone: attendee.phoneNumber }),
      },
      now,
    );
  const tags = [...new Set([...person.tagIds, ...tagIds])];
  if (person.tagIds.length !== tags.length) {
    person.tagIds = tags;
    person.updatedAt = iso(now);
    person.version++;
  }
  return person;
}
function met(s: CalendarState, now: number, recent: boolean) {
  const saved = new Set([...s.contacts, ...s.dismissed].map((c) => c.email));
  const people = new Map<string, Suggestion>();
  const rows = s.bookings
    .filter((b) => b.status === "accepted" && !b.absent)
    .sort((a, b) => b.start.localeCompare(a.start));
  for (const b of rows) {
    const { name, email } = b.attendee;
    if (!email || (recent ? b.end > iso(now) : saved.has(email))) continue;
    const row = people.get(email) ?? { email, name, meetings: 0, lastMet: null };
    if (b.end <= iso(now)) {
      row.meetings++;
      row.lastMet ??= b.start;
    }
    people.set(email, row);
  }
  return [...people.values()].sort(
    (a, b) => (b.lastMet ?? "").localeCompare(a.lastMet ?? "") || a.email.localeCompare(b.email),
  );
}
export function contactRoutes(s: CalendarState, { method, parts, body, q, now, headers }: Call) {
  const [, id, op, sub] = parts;
  const get = method === "GET",
    create = method === "POST",
    remove = method === "DELETE";
  if (parts.length > 4) return unknown();
  if (!id) {
    if (create) return saveContact(s, body, now);
    if (!get) return unknown();
    const search = (q.get("search") ?? "").toLowerCase();
    const favorite = q.get("isFavorite");
    const tags = queryArray(q, "tagIds"),
      ids = queryArray(q, "contactIds");
    const rows = s.contacts.filter(
      (c) =>
        (!ids.length || ids.includes(c.id)) &&
        (!tags.length || tags.some((t) => c.tagIds.includes(t))) &&
        (!favorite || String(c.isFavorite) === favorite) &&
        [c.name, c.email, c.phone].some((x) => x?.toLowerCase().includes(search)),
    );
    rows.sort(
      (a, b) =>
        Number(b.isFavorite) - Number(a.isFavorite) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
    return paginate(rows, q, (x) => x.id);
  }
  if (id === "tags" && !op) {
    if (get) return s.contactTags;
    if (create) {
      const input = parse(tagSchema, body);
      if (s.contactTags.some((t) => t.name.toLowerCase() === input.name.toLowerCase()))
        conflict("This tag exists.");
      const row = { ...input, id: crypto.randomUUID() };
      s.contactTags.push(row);
      return row;
    }
    return unknown();
  }
  if (id === "suggestions" && op === "dismissals" && !sub && create) {
    const input = parse(v.strictObject({ email }), body);
    if (!s.dismissed.some((x) => x.email === input.email))
      s.dismissed.push({ ...input, id: crypto.randomUUID() });
    return input;
  }
  if ((id === "suggestions" || id === "recently-met") && !op && get)
    return paginate(met(s, now, id === "recently-met"), q, (p) => p.email);
  const person = requireValue(s.contacts.find((c) => c.id === id));
  checkVersion({ headers }, person.version);
  if (!op) {
    if (get) return person;
    if (method === "PATCH") return saveContact(s, body, now, person);
    if (remove) {
      s.contacts = s.contacts.filter((c) => c !== person);
      return { id };
    }
  }
  if (op === "note" && get && !sub) return { note: person.note };
  if (op === "history" && get && !sub) {
    const rows = s.bookings
      .filter(
        (b) =>
          (person.email && b.attendee.email === person.email) ||
          (person.phone && digits(b.attendee.phoneNumber) === digits(person.phone)),
      )
      .sort((a, b) => b.start.localeCompare(a.start))
      .map(({ uid, title, start, end, status, absent }) => ({
        uid,
        title,
        start,
        end,
        status,
        absent,
      }));
    return paginate(rows, q, (x) => x.uid);
  }
  if (op === "tags" && ((create && !sub) || (remove && sub))) {
    const tagId = parse(idSchema, sub ?? body.tagId);
    requireValue(s.contactTags.find((t) => t.id === tagId));
    person.tagIds = remove
      ? person.tagIds.filter((t) => t !== tagId)
      : [...new Set([...person.tagIds, tagId])];
    person.version++;
    person.updatedAt = iso(now);
    return person;
  }
  return unknown();
}
