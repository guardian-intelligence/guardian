import * as v from "valibot";
import {
  answersSchema,
  bookingAttendeeSchema,
  idSchema,
  apiBase,
  instant,
  int,
  line,
  notes,
  prefix,
  questionSchema,
  slugSchema,
  zoneSchema,
} from "./model";

export const eventPage = (slug: string) => prefix + "/e/" + slug;
export const ticketPage = (receipt: string) => prefix + "/rsvp#" + receipt;
const times = { startTime: instant, endTime: instant };
const repeat = v.strictObject({
  frequency: v.picklist(["daily", "weekly", "monthly"]),
  count: int(2, 52),
});
export const addSessionsSchema = v.strictObject({ ...times, repeat: v.optional(repeat) });
export const sessionSchema = v.strictObject(times);
export type SessionTime = v.InferOutput<typeof sessionSchema>;
export type EventSession = SessionTime & { id: string; cancelledAt: string | null };
const capacity = v.optional(v.nullable(int(1, 100000)), null);
const details = { label: v.optional(line(100, 0), ""), capacity };
export const placeSchema = v.variant("type", [
  v.strictObject({ type: v.literal("address"), address: line(400), ...details }),
  v.strictObject({
    type: v.literal("link"),
    link: v.pipe(
      line(2048),
      v.url(),
      v.check((s) => {
        const u = new URL(s);
        return u.protocol === "https:" && !u.username && !u.password;
      }),
    ),
    ...details,
  }),
]);
export type Place = v.InferOutput<typeof placeSchema> & { id: string };
export const coordinatesSchema = v.strictObject({
  latitude: v.pipe(v.number(), v.minValue(-90), v.maxValue(90)),
  longitude: v.pipe(v.number(), v.minValue(-180), v.maxValue(180)),
});
const nullableTime = v.optional(v.nullable(instant), null);
export const eventMediaPath = (id: string) => apiBase + "/event-media/" + id;
export type EventMedia = {
  id: string;
  eventId: string;
  kind: "cover" | "avatar";
  width: number;
  height: number;
  createdAt: string;
  size: number;
};
export type CoverImage = {
  coverImageUrl: string;
  coverImageWidth: number;
  coverImageHeight: number;
};
const safeUrl = v.pipe(
  line(2048),
  v.url(),
  v.check((s) => {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password;
  }),
);
const personLink = v.strictObject({ url: safeUrl });
const lineupPerson = v.strictObject({
  name: line(),
  role: v.optional(v.nullable(line(140)), null),
  avatarUrl: v.optional(v.nullable(line(500)), null),
  links: v.optional(v.pipe(v.array(personLink), v.maxLength(5)), []),
  media: v.optional(
    v.pipe(
      v.array(
        v.strictObject({ ...personLink.entries, label: v.optional(v.nullable(line(120)), null) }),
      ),
      v.maxLength(6),
    ),
    [],
  ),
});
export type Presenter = v.InferOutput<typeof lineupPerson>;
const color = v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i));
export const patterns = [
  "aurora",
  "tide",
  "satin",
  "resonance",
  "veil",
  "facet",
  "lumen",
  "contour",
  "recess",
  "halftone",
  "strata",
] as const;
const background = v.strictObject({
  effect: v.picklist(patterns),
  colors: v.tuple([color, color, color]),
});
export type EventBackground = v.InferOutput<typeof background>;
const lineup = v.strictObject({ people: v.pipe(v.array(lineupPerson), v.maxLength(30)) });
const agendaItem = v.strictObject({
  content: line(500),
  people: v.optional(v.pipe(v.array(lineupPerson), v.maxLength(10)), []),
  startTime: nullableTime,
  endTime: nullableTime,
  timeLabel: v.optional(v.nullable(line(50)), null),
});
const roster = v.pipe(
  v.array(v.strictObject({ userId: v.union([v.literal("owner"), idSchema]) })),
  v.maxLength(101),
  v.check((rows) => new Set(rows.map((x) => x.userId)).size === rows.length),
);
export type DraftCoHost = { id: string; email: string; status: "DRAFT"; updatedAt: string };
export const presents = (e: Gathering, id: string) =>
  id === "owner" || !!e.hosts?.some((x) => x.userId === id);
export const generalSchema = v.strictObject({
  title: line(),
  description: v.optional(notes, ""),
  timeZone: zoneSchema,
  slug: v.optional(slugSchema),
  visibility: v.optional(v.picklist(["PUBLIC", "UNLISTED"]), "PUBLIC"),
  category: v.optional(v.picklist(["meetup", "conference", "music", "sports"]), "meetup"),
  theme: v.optional(v.nullable(v.picklist(["light", "dark"])), null),
  showPresentedBy: v.optional(v.boolean(), true),
  hosts: v.optional(roster, []),
  capacity,
  waitlistEnabled: v.optional(v.boolean(), false),
  autoOffer: v.optional(v.boolean(), true),
  requiresApproval: v.optional(v.boolean(), false),
  guestList: v.optional(v.picklist(["hidden", "names", "count"]), "count"),
  registrationOpensAt: nullableTime,
  registrationClosesAt: nullableTime,
  registrationFields: v.optional(v.pipe(v.array(questionSchema), v.maxLength(24)), []),
  schedule: v.optional(v.pipe(v.array(agendaItem), v.maxLength(50)), []),
  lineup: v.optional(v.nullable(lineup), null),
  liveStreams: v.optional(v.pipe(v.array(personLink), v.maxLength(5)), []),
  background: v.optional(v.nullable(background), null),
});
export type EventConfig = v.InferOutput<typeof generalSchema>;
export const newEventSchema = v.strictObject({
  ...generalSchema.entries,
  ...times,
  kind: v.optional(v.picklist(["single", "series"]), "single"),
  repeat: v.optional(repeat),
  additionalSessions: v.optional(v.pipe(v.array(sessionSchema), v.maxLength(51)), []),
  locations: v.optional(v.pipe(v.array(placeSchema), v.maxLength(10)), []),
});
export type NewEvent = v.InferInput<typeof newEventSchema>;
export interface Gathering extends EventConfig {
  teamId?: string;
  coHosts?: DraftCoHost[];
  cover?: CoverImage;
  id: string;
  slug: string;
  kind: "single" | "series";
  state: "draft" | "published" | "cancelled";
  sessions: EventSession[];
  locations: Place[];
  coordinates: v.InferOutput<typeof coordinatesSchema> | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  history: { at: string; action: string; reason: string }[];
}
export const guestSchema = v.strictObject({
  attendee: bookingAttendeeSchema,
  rsvpResponse: v.optional(v.picklist(["YES", "MAYBE"]), "YES"),
  sessionId: v.optional(idSchema),
  locationId: v.optional(v.nullable(idSchema), null),
  answers: v.optional(answersSchema, {}),
  notes: v.optional(notes, ""),
  shareName: v.optional(v.boolean(), false),
});
export const statuses = [
  "confirmed",
  "pending",
  "waitlisted",
  "offered",
  "expired",
  "declined",
  "cancelled",
] as const;
export type RegistrationState = (typeof statuses)[number];
export interface Registration extends Omit<v.InferOutput<typeof guestSchema>, "rsvpResponse"> {
  rsvpResponse: "YES" | "MAYBE" | "NO";
  id: string;
  receiptId: string;
  eventId: string;
  sessionId: string;
  state: RegistrationState;
  createdAt: string;
  updatedAt: string;
  sequence: number;
  offerUntil: string | null;
  checkedInAt: string | null;
  checkInToken?: string;
  version: number;
}
export type CheckInResult = {
  kind: "checked_in" | "already_checked_in" | "not_confirmed";
  status: string;
  checkedInAt: string | null;
  registration: Pick<Registration, "id" | "sessionId" | "state"> & { name: string };
};
export type PublicSession = EventSession & {
  open: boolean;
  full: boolean;
  count: number | null;
  names: string[];
  fullLocations: string[];
  closedReason: string;
};
export type PublicEvent = Pick<
  Gathering,
  | "title"
  | "description"
  | "slug"
  | "timeZone"
  | "kind"
  | "category"
  | "cover"
  | "background"
  | "lineup"
  | "liveStreams"
  | "theme"
  | "guestList"
  | "showPresentedBy"
  | "registrationFields"
  | "schedule"
  | "waitlistEnabled"
  | "requiresApproval"
  | "state"
> & {
  organizer: { name: string; username: string; bio: string };
  hosts: { name: string }[];
  sessions: PublicSession[];
  locations: { id: string; label: string; type: Place["type"]; address: string }[];
};
export type Ticket = {
  registration: Registration;
  position: number | null;
  event: PublicEvent;
  location: string;
};
export interface EventState {
  gatherings: Gathering[];
  eventMedia: EventMedia[];
  registrations: Registration[];
}
export const liveRegistration = (r: Registration) =>
  ["confirmed", "pending", "waitlisted", "offered"].includes(r.state);
export const takesSeat = (r: Registration) => r.state === "confirmed" || r.state === "offered";
