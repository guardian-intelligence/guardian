import { descriptionBlocksSchema } from "./description";
import type { AdditionalGuest } from "./bookingActions";
import type { SequenceState, SequenceTag } from "./sequenceModel";
import type { TeamState } from "./teamModel";
import type { ConnectionState } from "./calendarModel";
import type { ViewState } from "./viewModel";
import type { AvailabilityOverride } from "./restrictions";
import type { RoutingState } from "./routingModel";
import type { InviteState } from "./inviteText";
import type { EventCommunications } from "./audienceModel";
import type { EventState } from "./eventModel";
import type { AutomationState } from "./workflows";
import type { AddressBook } from "./contacts";
import {
  appearanceSchema,
  layouts,
  themeSchema,
  type PageAppearance,
  type Layout,
} from "./appearance";
export { layouts, type Layout };
import type { DiscoverState, Offer } from "./discoverModel";
import * as v from "valibot";
import { validDay, validZone, weekdays } from "./time";

import type { Proposal, ProposalReview } from "./proposalModel";
export const line = (max = 120, min = 1) =>
  v.pipe(
    v.string(),
    v.trim(),
    v.minLength(min),
    v.maxLength(max),
    v.check((s) => !/[\r\n]/.test(s) && !s.includes("\0")),
  );
export function tagKey(value: string) {
  return value.normalize("NFC").toLowerCase();
}
export function distinctTags(values: readonly string[]) {
  const tags = new Map<string, string>();
  for (const value of values) {
    const key = tagKey(value);
    if (!tags.has(key)) tags.set(key, value);
  }
  return [...tags.values()];
}
export const personalTags = v.pipe(
  v.array(line(40)),
  v.maxLength(16),
  v.transform((values) => distinctTags(values)),
);
export const notes = v.pipe(v.string(), v.trim(), v.maxLength(2000));
export const email = v.pipe(line(254), v.email(), v.toLowerCase());
export const idSchema = v.pipe(v.string(), v.uuid());
export const slugSchema = v.pipe(line(70), v.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/));
export const zoneSchema = v.pipe(v.string(), v.check(validZone, "Choose an IANA time zone."));
export const dateSchema = v.pipe(v.string(), v.check(validDay, "Choose a calendar date."));
export const instant = v.pipe(
  v.string(),
  v.isoTimestamp(),
  v.check(
    (t) => validDay(t.slice(0, 10)) && Number.isFinite(Date.parse(t)),
    "Use an ISO timestamp with a time zone.",
  ),
  v.transform((t) => new Date(t).toISOString()),
);
export const optionTimes = v.pipe(v.array(instant), v.minLength(1), v.maxLength(3));
export const alternativeTimes = v.strictObject({ starts: optionTimes, timeZone: zoneSchema });
export type AlternativeTimes = v.InferOutput<typeof alternativeTimes> & {
  id: string;
  eventTypeId: string;
  version: number;
  createdAt: string;
};
export const int = (min: number, max: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
export const duration = int(1, 1440);
const time = v.pipe(v.string(), v.regex(/^([01]\d|2[0-3]):[0-5]\d$/));
const endTime = v.union([time, v.literal("24:00")]);
const hours = { startTime: time, endTime };
const off = v.optional(v.boolean(), false);
const blank = v.optional(line(250, 0), "");
const limit = v.optional(int(0, 100000), 0);
export const limitsSchema = v.strictObject({ day: limit, week: limit, month: limit, year: limit });
export type Limits = v.InferOutput<typeof limitsSchema>;
export const unlimited = () => v.parse(limitsSchema, {});
export const avatarPath = (id: string) => apiBase + "/profile-images/" + id;
export const profileSchema = v.strictObject({
  avatarUrl: v.optional(
    v.pipe(v.string(), v.regex(/^\/calendar\/api\/v2\/profile-images\/[a-f\d-]{36}$/)),
  ),
  name: line(80),
  username: slugSchema,
  bio: v.optional(notes, ""),
  timeZone: zoneSchema,
  bookingLimitsCount: v.optional(limitsSchema, {}),
  weekStart: v.optional(v.picklist(weekdays), "Sunday"),
  timeFormat: v.optional(v.picklist([12, 24])),
  theme: v.optional(themeSchema, "system"),
  bookingAppearance: v.optional(appearanceSchema),
});
export type Profile = v.InferOutput<typeof profileSchema>;
export const weeklyHours = () => [
  { days: weekdays.slice(1, 6), startTime: "09:00", endTime: "17:00" },
];
export const scheduleSchema = v.strictObject({
  name: line(100),
  timeZone: zoneSchema,
  isDefault: off,
  availability: v.optional(
    v.pipe(
      v.array(
        v.strictObject({
          ...hours,
          days: v.pipe(v.array(v.picklist(weekdays)), v.minLength(1), v.maxLength(7)),
        }),
      ),
      v.maxLength(70),
    ),
    weeklyHours,
  ),
  overrides: v.optional(
    v.pipe(v.array(v.strictObject({ ...hours, date: dateSchema })), v.maxLength(366)),
    [],
  ),
});
export type Schedule = v.InferOutput<typeof scheduleSchema> & { id: string; version?: number };
export const tripSchema = v.strictObject({
  timeZone: zoneSchema,
  startDate: dateSchema,
  endDate: v.nullable(dateSchema),
});
export type Trip = v.InferOutput<typeof tripSchema> & { id: string; version: number };
export type TravelPlan = {
  scheduleId: string;
  baseTimeZone: string;
  currentTimeZone: string;
  items: Trip[];
};
export const hostSchema = v.strictObject({
  name: line(80),
  scheduleId: idSchema,
  bookingLimitsCount: v.optional(limitsSchema, {}),
  weight: v.optional(int(1, 100), 1),
  priority: v.optional(int(0, 10), 0),
});
export type Host = v.InferOutput<typeof hostSchema> & { id: string };
export const absenceReasons = [
  "unspecified",
  "vacation",
  "travel",
  "sick",
  "public_holiday",
] as const;
export const noticeSchema = v.strictObject({
  reason: v.picklist(absenceReasons),
  note: v.optional(line(280, 0), ""),
});
export type AbsenceNotice = v.InferOutput<typeof noticeSchema> & { start: string; end: string };
export const awaySchema = v.strictObject({
  notice: v.optional(v.nullable(noticeSchema)),
  start: dateSchema,
  end: dateSchema,
  reason: blank,
  notes: v.optional(notes, ""),
  scheduleId: v.optional(v.nullable(idSchema), null),
});
export const timeOffReviewSchema = v.pick(awaySchema, ["start", "end", "scheduleId"]);
export type Away = v.InferOutput<typeof awaySchema> & { id: string; version?: number };
export const busySchema = v.strictObject({
  start: instant,
  end: instant,
  title: v.optional(line(), "Busy"),
  scheduleId: v.optional(v.nullable(idSchema), null),
});
export type Busy = v.InferOutput<typeof busySchema> & { id: string };
const fieldKey = v.pipe(line(80), v.regex(/^[A-Za-z0-9_-]+$/));
const emailRules = v.pipe(v.array(v.pipe(line(254), v.toLowerCase())), v.maxLength(100));
export const emailFilters = {
  excludeEmails: v.optional(emailRules),
  requireEmails: v.optional(emailRules),
};
export const systemNames = [
  "name",
  "email",
  "attendeePhoneNumber",
  "location",
  "title",
  "notes",
  "guests",
  "rescheduleReason",
] as const;
export const systemSchema = v.strictObject({
  field: v.picklist(systemNames),
  slug: v.optional(v.picklist(systemNames)),
  variant: v.optional(v.picklist(["fullName", "splitName"])),
  required: v.optional(v.boolean()),
  hidden: v.optional(v.boolean()),
  label: v.optional(line(200)),
  placeholder: v.optional(line(250, 0)),
  disableOnPrefill: v.optional(v.boolean()),
  firstNameLabel: v.optional(line(200)),
  firstNamePlaceholder: v.optional(line(250, 0)),
  lastNameLabel: v.optional(line(200)),
  lastNamePlaceholder: v.optional(line(250, 0)),
  lastNameRequired: v.optional(v.boolean()),
  ...emailFilters,
});
export type DefaultQuestion = v.InferOutput<typeof systemSchema>;
export type DefaultKey = DefaultQuestion["field"];
export const questionSchema = v.strictObject({
  slug: fieldKey,
  field: v.optional(v.literal("custom")),
  placeholder: v.optional(line(250, 0)),
  disableOnPrefill: v.optional(v.boolean()),
  hidden: v.optional(v.boolean()),
  minLength: v.optional(int(0, 2000)),
  maxLength: v.optional(int(1, 2000)),
  ...emailFilters,
  showWhen: v.optional(
    v.nullable(
      v.strictObject({
        fieldSlug: fieldKey,
        anyOf: v.pipe(v.array(line()), v.minLength(1), v.maxLength(40)),
      }),
    ),
  ),
  label: line(200),
  type: v.pipe(
    v.picklist([
      "shortText",
      "longText",
      "radioGroup",
      "multiEmail",
      "multiSelect",
      "checkboxGroup",
      "address",
      "text",
      "textarea",
      "select",
      "number",
      "checkbox",
      "phone",
      "url",
      "email",
      "radio",
    ]),
    v.transform((t) =>
      t === "shortText" ? "text" : t === "longText" ? "textarea" : t === "radioGroup" ? "radio" : t,
    ),
  ),
  required: off,
  options: v.optional(v.pipe(v.array(line()), v.maxLength(40)), []),
  when: v.optional(v.nullable(v.strictObject({ field: fieldKey, equals: line(250) })), null),
});
export type Question = v.InferOutput<typeof questionSchema>;
const recurrence = v.strictObject({
  frequency: v.picklist(["weekly", "monthly", "yearly"]),
  interval: v.optional(int(1, 20), 1),
  occurrences: int(2, 52),
});
const seats = v.strictObject({
  seatsPerTimeSlot: int(1, 1000),
  showAvailabilityCount: off,
  showAttendeeInfo: off,
});
const approval = v.strictObject({ type: v.literal("always") });
const defaultTrue = v.optional(v.boolean(), true);
export const inviteDefaultsSchema = v.strictObject({
  title: v.optional(line(), "Quick chat"),
  lengthInMinutes: v.optional(duration, 30),
  location: blank,
  holdOptions: defaultTrue,
  allowGuests: defaultTrue,
  requireApproval: off,
  h24: off,
  minimumBookingNotice: v.optional(int(0, 525600), 0),
  beforeEventBuffer: v.optional(int(0, 1440), 0),
  afterEventBuffer: v.optional(int(0, 1440), 0),
});
export type InviteDefaults = v.InferOutput<typeof inviteDefaultsSchema>;
export type InvitePreferences = { version: number; settings: InviteDefaults | null };
// The plain location string remains the fast path for one place. An
// explicit list separates host-supplied details from the guest's selection.
const placeLabel = v.optional(line(100, 0), "");
const hostPlace = { label: placeLabel, public: off };
export const placeSchema = v.variant("type", [
  v.strictObject({ type: v.literal("address"), address: line(250), ...hostPlace }),
  v.strictObject({ type: v.literal("link"), link: line(250), ...hostPlace }),
  v.strictObject({ type: v.literal("phone"), phone: line(40), ...hostPlace }),
  v.strictObject({ type: v.literal("custom"), location: line(250), ...hostPlace }),
  v.strictObject({ type: v.literal("attendeeAddress"), label: placeLabel }),
  v.strictObject({ type: v.literal("attendeePhone"), label: placeLabel }),
  v.strictObject({ type: v.literal("attendeeDefined"), label: placeLabel }),
]);
export type MeetingPlace = v.InferOutput<typeof placeSchema>;
export type PublicPlace = {
  index: number;
  type: MeetingPlace["type"];
  label: string;
  hidden: boolean;
};
const position = { index: v.optional(int(0, 5)), version: v.optional(int(1, 2147483647)) };
export const selectionPlaceSchema = v.variant("type", [
  v.strictObject({ ...position, type: v.picklist(["address", "link", "phone", "custom"]) }),
  v.strictObject({ ...position, type: v.literal("attendeeAddress"), address: line(250) }),
  v.strictObject({ ...position, type: v.literal("attendeePhone"), phone: line(40) }),
  v.strictObject({ ...position, type: v.literal("attendeeDefined"), location: line(250) }),
]);
export type PlaceSelection = v.InferOutput<typeof selectionPlaceSchema>;
// Editing a booking takes a concrete place, never an option index, an
// invitation to a provider or a request to contact a guest.
export const locationChangeSchema = v.strictObject({
  location: v.union([
    line(250, 0),
    v.variant("type", [
      v.strictObject({ type: v.picklist(["address", "attendeeAddress"]), address: line(250) }),
      v.strictObject({ type: v.picklist(["phone", "attendeePhone"]), phone: line(40) }),
      v.strictObject({ type: v.picklist(["custom", "attendeeDefined"]), location: line(250) }),
      v.strictObject({ type: v.literal("link"), link: line(250) }),
    ]),
  ]),
  notifyHosts: v.optional(v.literal(false)),
});
export const bookerLayoutsSchema = v.strictObject({
  defaultLayout: v.picklist(layouts),
  enabledLayouts: v.pipe(v.array(v.picklist(layouts)), v.minLength(1), v.maxLength(3)),
});
export const bookingWindowSchema = v.union([
  v.strictObject({ disabled: v.literal(true) }),
  v.strictObject({
    type: v.literal("range"),
    value: v.pipe(v.array(dateSchema), v.length(2)),
    disabled: v.optional(v.literal(false)),
  }),
  v.strictObject({
    type: v.picklist(["businessDays", "calendarDays"]),
    value: int(1, 366),
    rolling: v.optional(v.boolean(), false),
    disabled: v.optional(v.literal(false)),
  }),
]);
export type BookingWindow = v.InferOutput<typeof bookingWindowSchema>;
export const eventSchema = v.strictObject({
  title: line(),
  slug: v.optional(slugSchema),
  description: v.optional(notes, ""),
  descriptionBlocks: v.optional(v.nullable(descriptionBlocksSchema)),
  lengthInMinutes: duration,
  lengthInMinutesOptions: v.optional(v.pipe(v.array(duration), v.maxLength(8)), []),
  location: blank,
  locations: v.optional(v.pipe(v.array(placeSchema), v.maxLength(6))),
  hideLocation: off,
  customName: v.optional(line(500, 0), ""),
  defaultGuests: v.optional(v.nullable(v.pipe(v.array(email), v.maxLength(10))), null),
  hideCalendarNotes: off,
  hideCalendarAnswers: off,
  hideCalendarEventDetails: off,
  hideOrganizerEmail: v.optional(v.boolean(), true),
  privateNoteEnabled: off,
  privateNoteMode: v.optional(
    v.picklist(["duplicate_event", "separate_events"]),
    "duplicate_event",
  ),
  privateNoteTemplate: v.optional(notes, ""),
  destinationCalendar: v.optional(
    v.nullable(v.strictObject({ integration: v.literal("anveio"), externalId: line(72) })),
    null,
  ),
  hidden: off,
  enabled: defaultTrue,
  scheduleId: v.optional(v.nullable(idSchema), null),
  mode: v.optional(v.picklist(["personal", "roundRobin", "collective"]), "personal"),
  teamId: v.optional(v.nullable(idSchema), null),
  hostIds: v.optional(v.pipe(v.array(idSchema), v.maxLength(100)), []),
  fixedHostIds: v.optional(v.pipe(v.array(idSchema), v.maxLength(100)), []),
  assignAllTeamMembers: off,
  isRRWeightsEnabled: v.optional(v.boolean(), true),
  hostSettings: v.optional(
    v.pipe(
      v.array(
        v.strictObject({
          id: idSchema,
          priority: v.optional(int(0, 4)),
          scheduleId: v.optional(v.nullable(idSchema)),
          weight: v.optional(int(1, 10000)),
        }),
      ),
      v.maxLength(100),
    ),
    [],
  ),
  slotInterval: v.optional(int(1, 1440)),
  offsetStart: v.optional(int(0, 1439), 0),
  minimumBookingNotice: v.optional(int(0, 525600), 0),
  beforeEventBuffer: v.optional(int(0, 1440), 0),
  afterEventBuffer: v.optional(int(0, 1440), 0),
  bookingLimitsCount: v.optional(limitsSchema, {}),
  bookingLimitsDuration: v.optional(limitsSchema, {}),
  bookerActiveBookingsLimit: v.optional(int(0, 1000), 0),
  onlyShowFirstAvailableSlot: off,
  showOptimizedSlots: off,
  windowDays: v.optional(int(1, 366), 60),
  bookingWindow: v.optional(v.nullable(bookingWindowSchema)),
  from: v.optional(v.nullable(dateSchema), null),
  to: v.optional(v.nullable(dateSchema), null),
  bookingFields: v.optional(v.pipe(v.array(questionSchema), v.maxLength(24)), []),
  systemFields: v.optional(v.pipe(v.array(systemSchema), v.maxLength(systemNames.length))),
  seats: v.optional(v.nullable(seats), null),
  confirmationPolicy: v.optional(v.nullable(approval), null),
  bookingProposalCount: v.optional(v.nullable(int(1, 5)), null),
  recurrence: v.optional(v.nullable(recurrence), null),
  allowGuests: defaultTrue,
  disableCancelling: off,
  disableRescheduling: off,
  reschedulingCutoff: v.optional(int(0, 525600), 0),
  allowReschedulingPastBookings: off,
  allowReschedulingCancelledBookings: off,
  cancellationReasonPolicy: v.optional(v.picklist(["none", "host", "attendee", "both"]), "none"),
  lockTimeZoneToggleOnBookingPage: off,
  inheritLayouts: v.optional(v.boolean()),
  layouts: v.optional(v.pipe(v.array(v.picklist(layouts)), v.minLength(1), v.maxLength(3)), [
    ...layouts,
  ]),
  weekStart: v.optional(v.nullable(v.picklist(weekdays)), null),
  color: v.optional(v.pipe(v.string(), v.regex(/^#[a-fA-F0-9]{6}$/)), "#08785e"),
  tags: v.optional(personalTags, []),
  holdOptions: off,
  // The one-off extension shares all booking and conflict checks.
  options: v.optional(optionTimes),
  timeZone: v.optional(zoneSchema),
  organizerName: v.optional(line(80)),
  expiresAt: v.optional(v.nullable(instant), null),
});
export type EventInput = v.InferInput<typeof eventSchema>;
const selectionSchema = v.strictObject({
  starts: optionTimes,
  lengthInMinutes: duration,
});
export type OptionSelection = v.InferOutput<typeof selectionSchema>;
export type EventType = v.InferOutput<typeof eventSchema> & {
  // Scoped to a private link at read time. Never persisted on the parent event type.
  selection?: OptionSelection | undefined;
  id: string;
  slug: string;
  createdAt: string;
  version: number;
  consumed: boolean;
};
export const privateSchema = v.strictObject({
  timeOptions: v.optional(selectionSchema),
  expiresAt: v.optional(v.nullable(instant), null),
  maxUsageCount: v.optional(v.union([v.literal(-1), int(1, 10000)]), 1),
});
export type PrivateLink = v.InferOutput<typeof privateSchema> & {
  version?: number;
  id: string;
  eventTypeId: string;
  uses: number;
};
export const attendeeSchema = v.strictObject({
  name: line(),
  email,
  timeZone: zoneSchema,
  phoneNumber: v.optional(line(40)),
  language: v.optional(line(24)),
});
export const bookingAttendeeSchema = v.strictObject({
  ...attendeeSchema.entries,
  email: v.optional(v.union([email, v.literal("")]), ""),
});
export const guestsSchema = v.pipe(v.array(email), v.maxLength(20));
export const answerSchema = v.union([
  v.pipe(v.string(), v.trim(), v.maxLength(2000)),
  v.boolean(),
  v.pipe(v.number(), v.finite()),
  v.pipe(v.array(line(254)), v.maxLength(40)),
]);
export const answersSchema = v.pipe(
  v.record(fieldKey, answerSchema),
  v.check((a) => Object.keys(a).length <= 24),
);
export const selection = {
  eventTypeId: v.optional(idSchema),
  eventTypeSlug: v.optional(slugSchema),
  username: v.optional(slugSchema),
  privateLinkId: v.optional(idSchema),
};
export const bookSchema = v.strictObject({
  discovery: v.optional(v.strictObject({ listingId: idSchema, version: int(1, 2147483647) })),
  ...selection,
  routingFormResponseId: v.optional(idSchema),
  start: instant,
  location: v.optional(selectionPlaceSchema),
  attendee: bookingAttendeeSchema,
  title: v.optional(line(240, 0)),
  guests: v.optional(guestsSchema, []),
  bookingFieldsResponses: v.optional(answersSchema, {}),
  notes: v.optional(notes, ""),
  lengthInMinutes: v.optional(duration),
  reservationUid: v.optional(idSchema),
  recurrenceCount: v.optional(int(1, 52)),
  recurrenceStarts: v.optional(v.pipe(v.array(instant), v.minLength(1), v.maxLength(52))),
  metadata: v.optional(v.record(line(60), line(500, 0)), {}),
});
export type BookInput = v.InferOutput<typeof bookSchema>;
export const reserveSchema = v.strictObject({
  ...selection,
  routingFormResponseId: v.optional(idSchema),
  slotStart: instant,
  slotDuration: v.optional(duration),
  reservationDuration: v.optional(int(1, 10), 5),
  recurrenceCount: v.optional(int(1, 52)),
});
// Protect all reviewed meetings under one reservation and deadline.
export type ReviewedMeeting = {
  number: number;
  date: string;
  time: string;
  held: boolean;
  changed: boolean;
  start: string | null;
  end: string | null;
};
export type SeriesReview = { timeZone: string; meetings: ReviewedMeeting[] };
export type SeriesOptions = {
  occurrence: number;
  day: string;
  from: string;
  to: string;
  times: Slot[];
};
export const heldWindows = (rows: Reservation[]) =>
  rows.flatMap((row) => {
    if (!row.series) return [row];
    return [
      row,
      ...row.series.meetings
        .slice(1)
        .flatMap(({ held, start, end }) => (held && start && end ? [{ ...row, start, end }] : [])),
    ];
  });
export type Reservation = {
  series?: SeriesReview;
  reservationDuration?: number;
  holdVersion?: number;
  attemptId?: string;
  routingFormResponseId?: string | undefined;
  uid: string;
  eventTypeId: string;
  start: string;
  end: string;
  expiresAt: string;
  hostIds: string[];
  before: number;
  after: number;
  privateLinkId: string | null;
};
export type Status = "accepted" | "pending" | "cancelled" | "rejected";
export type PublicHold = Pick<Reservation, "uid" | "start" | "end" | "expiresAt" | "series"> & {
  reference: string;
  reservationUid: string;
  reservationUntil: string;
  reservationDuration?: number;
  eventTypeId: string;
  slotStart: string;
  slotEnd: string;
  slotDuration: number;
  holdVersion: number;
  serverTime: string;
};
export interface Booking {
  uid: string;
  seatUid?: string | undefined;
  discovery?: Offer | undefined;
  sessionUid?: string | undefined;
  seatApproval?: boolean | undefined;
  shareSeatName?: boolean | undefined;
  sequenceBooking?: SequenceTag | undefined;
  teamId?: string | undefined;
  // The public event UID can appear in calendar files and analytics. Only this separate receipt reference permits guest changes.
  receiptId: string;
  eventTypeId: string;
  title: string;
  description: string;
  organizerName: string;
  timeZone: string;
  location: string;
  hostIds: string[];
  hostNames: string[];
  privateLinkId: string | null;
  seriesId: string | null;
  start: string;
  end: string;
  before: number;
  after: number;
  lengthInMinutes: number;
  attendee: BookInput["attendee"];
  guests: string[];
  guestProfiles?: AdditionalGuest[];
  calendarPolicy?: Pick<
    EventType,
    | "customName"
    | "hideCalendarNotes"
    | "hideCalendarAnswers"
    | "hideCalendarEventDetails"
    | "hideOrganizerEmail"
    | "privateNoteEnabled"
    | "privateNoteMode"
    | "privateNoteTemplate"
  > & {
    pendingLocation?: string;
    defaultGuests: string[];
    fieldLabels: Record<string, string>;
    hiddenFields: string[];
  };
  hostAbsent?: boolean;
  absentGuests?: string[];
  // Once an organizer replaces a one-off offer only the new choices
  // remain valid, including after a successful move. The spent invitation
  // keeps its original times for the organizer's history.
  replacementOptions?: string[];
  changeRequest?: {
    requestedAt: string;
    expiresAt: string;
    reason: string;
    priorStatus: "accepted" | "pending";
  };
  bookingFieldsResponses: BookInput["bookingFieldsResponses"];
  topic?: string;
  notes: string;
  metadata: BookInput["metadata"];
  status: Status;
  absent: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
  history: { at: string; action: string; reason: string }[];
  privateNote: string;
  tags?: string[];
  timeOptions?: OptionSelection | undefined;
}
export interface Slot {
  start: string;
  end: string;
  seatsRemaining?: number;
  seatNotice?: "filling" | "almost-full";
}
export type Listing = Pick<
  EventType,
  | "title"
  | "description"
  | "descriptionBlocks"
  | "slug"
  | "id"
  | "lengthInMinutes"
  | "lengthInMinutesOptions"
  | "mode"
  | "location"
  | "hideLocation"
  | "allowGuests"
  | "bookingFields"
  | "systemFields"
  | "bookingProposalCount"
  | "confirmationPolicy"
  | "recurrence"
  | "lockTimeZoneToggleOnBookingPage"
  | "disableCancelling"
  | "disableRescheduling"
  | "layouts"
  | "version"
> &
  PageAppearance & {
    avatarUrl?: string;
    organizerName: string;
    timeZone: string;
    username: string;
    weekStart: Profile["weekStart"];
    discovery?: Offer | undefined;
    absences?: AbsenceNotice[];
    oneOff: boolean;
    locationOptions?: PublicPlace[];
    seated?: boolean;
    shareSeatNames?: boolean;
    bookBy: string | null;
    options?: Slot[];
    privateLinkId?: string;
    firstDay: string;
    lastDay: string;
  };
export type GuestBooking = Omit<
  Booking,
  | "privateNote"
  | "tags"
  | "guestProfiles"
  | "calendarPolicy"
  | "hostAbsent"
  | "absentGuests"
  | "seatApproval"
  | "shareSeatName"
  | "timeOptions"
  | "replacementOptions"
  | "metadata"
  | "sequenceBooking"
  | "teamId"
  | "hostIds"
  | "privateLinkId"
  | "history"
  | "before"
  | "after"
> &
  Partial<PageAppearance> & {
    disableCancelling: boolean;
    disableRescheduling: boolean;
    otherAttendees?: string[];
    calendarTitle: string;
    cancellationReasonRequired: boolean;
    rescheduleBefore: string | null;
    bookAgain: string | null;
  };
export interface CalendarState
  extends
    DiscoverState,
    AddressBook,
    AutomationState,
    EventState,
    EventCommunications,
    InviteState,
    RoutingState,
    ViewState,
    SequenceState,
    TeamState,
    ConnectionState {
  profile: Profile;
  profileImages: { id: string }[];
  travelSchedules: Trip[];
  hosts: Host[];
  schedules: Schedule[];
  away: Away[];
  busy: Busy[];
  events: EventType[];
  links: PrivateLink[];
  reservations: Reservation[];
  holdRequests: { id: string; digest: string; until: string }[];
  proposals: Proposal[];
  alternatives: AlternativeTimes[];
  bookings: Booking[];
  availabilityOverrides: AvailabilityOverride[];
  ownerSessions: import("./ownerSession.server").OwnerSession[];
  calendarCopies: import("./copyActions.server").CopyRecord[];
  activity: import("./activity").ActivityRow[];
  onboarding: { id: "owner" }[];
  invitePreferences: (InvitePreferences & { id: "owner" })[];
  inviteDrafts: (import("./inviteDraft.server").DraftRecord & { id: "owner" })[];
  inviteRequests: {
    privateLinkId?: string;
    key: string;
    digest: string;
    eventTypeId: string;
    version: number;
    until: string;
  }[];
  requests: { key: string; digest: string; uids: string[]; until: string; receiptProof?: string }[];
}
export interface ComposerSummary {
  travel?: { current?: string; dates: Pick<Trip, "timeZone" | "startDate" | "endDate">[] };
  profile: Pick<
    Profile,
    | "name"
    | "username"
    | "timeZone"
    | "theme"
    | "weekStart"
    | "timeFormat"
    | "bookingAppearance"
    | "avatarUrl"
  >;
  pending: number;
  invite?: EventType;
  alternatives?: AlternativeTimes[];
  defaults?: InviteDefaults;
  savedDraft?: { version: number; available: boolean };
  setupComplete?: true;
  setup?: import("./onboarding.server").SetupDetails;
  template?: ReturnType<typeof import("./inviteTemplate").inviteTemplate>;
}
type Panel = Pick<ComposerSummary, "profile" | "pending">;
type ScheduleChoice = Pick<Schedule, "id" | "name" | "isDefault" | "timeZone">;
export interface CalendarSourcesView extends Panel {
  view: "apps";
  schedules: ScheduleChoice[];
}
export interface PreferencesView extends Pick<CalendarState, "profile" | "inviteRules"> {
  view: "settings";
  pending: number;
  schedules: ScheduleChoice[];
}
export interface AvailabilityView
  extends Panel, Pick<CalendarState, "schedules" | "busy" | "away"> {
  view: "availability";
}
export type TimeOffReview = {
  revision: string;
  meetings: (Pick<Booking, "uid" | "title" | "start" | "end"> & { name: string })[];
  options: { id: string; title: string; start: string; end: string }[];
};
export interface HomeView extends Pick<ComposerSummary, "profile" | "pending"> {
  view: "home";
  revision: string;
  today: number;
  upcoming: number;
  requests: number;
  links: number;
  next: (Pick<Booking, "uid" | "title" | "start" | "end"> & {
    name: string;
    guestTimeZone: string;
  })[];
}

export type LinkRow = Pick<
  EventType,
  | "id"
  | "teamId"
  | "slug"
  | "title"
  | "color"
  | "mode"
  | "timeZone"
  | "lengthInMinutes"
  | "createdAt"
  | "options"
  | "consumed"
  | "enabled"
  | "hidden"
  | "version"
  | "tags"
  | "holdOptions"
  | "minimumBookingNotice"
  | "expiresAt"
> & { bookingStatus?: Status };
export const linkFilters = {
  all: "All links",
  oneOff: "One-off invites",
  reusable: "Reusable links",
  open: "Open",
  closed: "Closed",
} as const;
export const quickSearchSchema = v.strictObject({ search: line(200) });
export type QuickMatches = {
  bookings: (Pick<Booking, "uid" | "title" | "start" | "status"> & { name: string })[];
  links: (Pick<EventType, "id" | "title" | "lengthInMinutes"> & { oneOff: boolean })[];
  totalBookings: number;
  totalLinks: number;
};
export const linkQuery = v.strictObject({
  page: v.optional(int(1, 1_000_000), 1),
  scope: v.optional(v.picklist(["all", "oneOff", "reusable", "open", "closed"]), "all"),
  search: v.optional(line(200, 0), ""),
  tag: v.optional(line(40, 0), ""),
});
export type LinkQuery = v.InferInput<typeof linkQuery>;
export interface LinksView extends Pick<ComposerSummary, "profile" | "pending"> {
  view: "links";
  tags: string[];
  page: number;
  total: number;
  pageSize: number;
  teams: Pick<CalendarState["teams"][number], "id" | "slug">[];
  events: LinkRow[];
  services: Pick<CalendarState["services"][number], "eventTypeId">[];
}
export interface LinkContext
  extends
    Pick<ComposerSummary, "profile">,
    Pick<CalendarState, "events" | "links" | "services" | "inviteRules"> {
  teams: Pick<CalendarState["teams"][number], "id" | "slug" | "name" | "hostIds">[];
  hosts: Pick<Host, "id" | "name" | "weight">[];
  bookingPools: Pick<CalendarState["bookingPools"][number], "name" | "eventTypeIds">[];
  schedules: Pick<Schedule, "id" | "name" | "timeZone" | "isDefault">[];
}
export interface LinkEditorView extends LinkContext {
  view: "linkEditor";
  pending: number;
}
export interface BookingContext
  extends Pick<ComposerSummary, "profile">, Pick<CalendarState, "events" | "inviteRules"> {
  bookings: (Pick<Booking, "uid" | "status" | "seatUid" | "version" | "sessionUid"> & {
    attendee: Pick<Booking["attendee"], "name" | "email" | "phoneNumber">;
  })[];
  hosts: Pick<Host, "id" | "name">[];
  schedules: Pick<Schedule, "id" | "isDefault" | "timeZone">[];
}
export interface AppointmentView extends BookingContext {
  view: "appointment";
  pending: number;
  booking: Booking;
}
export type Dashboard = Pick<
  CalendarState,
  | "profile"
  | "teams"
  | "bookingPools"
  | "hostAbsences"
  | "schedules"
  | "hosts"
  | "away"
  | "busy"
  | "events"
  | "links"
  | "bookings"
  | "inviteRules"
  | "savedViews"
  | "viewDefaults"
  | "services"
> & {
  revision: string;
  proposals: ProposalReview[];
  occupied: { start: string; end: string; expiresAt?: string }[];
};
export function freshState(zone = "UTC"): CalendarState {
  return {
    profile: v.parse(profileSchema, {
      name: "Anveio",
      username: "anveio",
      timeZone: zone,
      timeFormat: 12,
    }),
    travelSchedules: [],
    schedules: [
      {
        ...v.parse(scheduleSchema, { name: "Working hours", timeZone: zone, isDefault: true }),
        version: 1,
        id: crypto.randomUUID(),
      },
    ],
    sequences: [],
    loops: [],
    teams: [],
    bookingPools: [],
    hostAbsences: [],
    savedViews: [],
    calendarSources: [],
    calendarEntries: [],
    services: [],
    serviceRequests: [],
    serviceFavorites: [],
    destinations: [],
    calendarAssignments: [],
    viewDefaults: [],
    viewShares: [],
    routingForms: [],
    routingEntries: [],
    routingHistory: [],
    inviteRules: [],
    linkChanges: [],
    gatherings: [],
    eventMedia: [],
    profileImages: [],
    registrations: [],
    eventDrafts: [],
    eventMessages: [],
    workflows: [],
    webhooks: [],
    outbox: [],
    contacts: [],
    contactTags: [],
    dismissed: [],
    hosts: [],
    away: [],
    busy: [],
    events: [],
    links: [],
    reservations: [],
    holdRequests: [],
    proposals: [],
    alternatives: [],
    bookings: [],
    availabilityOverrides: [],
    ownerSessions: [],
    calendarCopies: [],
    activity: [],
    onboarding: [],
    invitePreferences: [],
    inviteDrafts: [],
    inviteRequests: [],
    requests: [],
  };
}
export function slugify(name: string) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 70)
    .replace(/^-|-$/g, "");
}
export const active = (b: Pick<Booking, "status">) =>
  b.status === "accepted" || b.status === "pending";
export function awaitingChange(b: Pick<Booking, "status" | "changeRequest">, now: number) {
  return (
    b.status === "cancelled" && !!b.changeRequest && Date.parse(b.changeRequest.expiresAt) > now
  );
}
export function movable(
  b: Pick<Booking, "status" | "start" | "changeRequest">,
  now: number,
  e?: EventType,
) {
  return (
    (active(b) && (Date.parse(b.start) > now || !!e?.allowReschedulingPastBookings)) ||
    awaitingChange(b, now)
  );
}
export function reasonRequired(e: EventType | undefined, host = false) {
  return (
    e?.cancellationReasonPolicy === "both" ||
    e?.cancellationReasonPolicy === (host ? "host" : "attendee")
  );
}
// A single guest on the owner's reusable, instant-confirmation link.
// One-off options, proposals, seats and series have their own acceptance flows.
export function canBookForGuest(e: EventType) {
  return (
    e.enabled &&
    e.mode === "personal" &&
    !e.teamId &&
    !e.options &&
    !e.selection &&
    !e.bookingProposalCount &&
    !e.seats &&
    !e.recurrence &&
    !e.confirmationPolicy
  );
}
// These bookings have an agreed length independent of the parent link.
// Host overrides affect availability, never a seat, service or segment length.
export function fixedMoveLength(
  b: Pick<Booking, "timeOptions" | "discovery" | "seatUid" | "sequenceBooking">,
) {
  return !!(b.timeOptions || b.discovery || b.seatUid || b.sequenceBooking);
}
export function moveLocked(b: Booking, e: EventType | undefined, now: number) {
  if (!e?.enabled || e.disableRescheduling) return true;
  if (awaitingChange(b, now)) return false;
  const until = Date.parse(b.start) - now;
  if (until <= 0) return !e.allowReschedulingPastBookings;
  return until < (e.reschedulingCutoff ?? 0) * 60000;
}
export function canRequestChange(b: Booking, e: EventType | undefined, now: number) {
  const choices = b.timeOptions?.starts;
  return (
    active(b) &&
    Date.parse(b.start) > now &&
    !!e?.enabled &&
    !e.disableRescheduling &&
    (!!e.options ||
      !choices ||
      choices.some((t) => t !== b.start && Date.parse(t) > now + e.minimumBookingNotice * 60000))
  );
}
export const prefix = "/calendar";
export const apiBase = prefix + "/api/v2";
export const visibleLocation = (location: string, hideLocation: boolean) =>
  hideLocation ? "Provided after confirmation" : location;
export const profilePath = (name: string) => prefix + "/p/" + name;
export const privatePath = (id: string) => prefix + "/i/" + id;
export const linkOwner = (
  e: { teamId?: string | null | undefined },
  ws: Pick<LinksView, "teams" | "profile">,
) => ws.teams.find((t) => t.id === e.teamId)?.slug ?? ws.profile.username;
export const publicPath = (
  e: Pick<EventType, "options" | "id" | "slug" | "teamId">,
  ws: Pick<LinksView, "teams" | "profile">,
) => (e.options ? privatePath(e.id) : profilePath(linkOwner(e, ws)) + "/" + e.slug);
export const bookingPath = (uid: string) => prefix + "/booking#" + uid;
export function visibleField(q: Question, answers: BookInput["bookingFieldsResponses"]) {
  if (q.hidden) return false;
  const key = q.showWhen?.fieldSlug ?? q.when?.field;
  if (!key) return true;
  if (!Object.hasOwn(answers, key)) return false;
  const value = answers[key];
  const choices = q.showWhen?.anyOf ?? [q.when!.equals];
  return Array.isArray(value)
    ? value.some((v) => choices.includes(v))
    : choices.includes(String(value));
}
