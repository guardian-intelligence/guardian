import * as v from "valibot";
import {
  dateSchema,
  idSchema,
  int,
  type Booking,
  type BookingContext,
  type EventType,
  type LinksView,
} from "./model";
import { personalCriteria, layout, type ViewState } from "./viewModel";
import type { ProposalReview } from "./proposalModel";

export const bookingSearch = v.variant("view", [
  v.strictObject({
    view: v.literal("list"),
    page: v.optional(int(1, 1_000_000), 1),
    ...personalCriteria,
    ...layout,
    download: v.optional(v.boolean(), false),
  }),
  v.strictObject({
    view: v.literal("calendar"),
    date: dateSchema,
    span: v.picklist(["Day", "Week", "Month"]),
    cancelled: v.optional(v.boolean(), false),
    link: v.optional(idSchema),
    download: v.optional(v.boolean(), false),
  }),
]);
export type BookingSearch = v.InferInput<typeof bookingSearch>;

export interface BookingIndex
  extends
    Pick<BookingContext, "profile" | "hosts">,
    Pick<ViewState, "savedViews" | "viewDefaults"> {
  view: "bookings";
  pending: number;
  revision: string;
  teams: (LinksView["teams"][number] & { name: string })[];
  schedules: (BookingContext["schedules"][number] & { name: string })[];
  tags: string[];
  linkCount: number;
  events: Pick<EventType, "id" | "title">[];
  invites: Pick<
    EventType,
    | "id"
    | "slug"
    | "teamId"
    | "title"
    | "mode"
    | "version"
    | "holdOptions"
    | "minimumBookingNotice"
    | "expiresAt"
    | "lengthInMinutes"
    | "options"
  >[];
  proposals: (Pick<ProposalReview, "id" | "title" | "version"> & {
    name: string;
    available: number;
    total: number;
    fields: { slug: string; label: string }[];
  })[];
}

export type BookingSummary = Pick<
  Booking,
  | "uid"
  | "title"
  | "lengthInMinutes"
  | "start"
  | "end"
  | "status"
  | "absent"
  | "createdAt"
  | "updatedAt"
  | "tags"
> & {
  name: string;
  guestTimeZone: string;
  contact?: string;
  location?: string;
  hostNames?: string[];
  rescheduleUntil?: string;
};
export type BookingList = {
  view: "list";
  bookings: BookingSummary[];
  selectedLinks: BookingIndex["events"];
  total: number;
  page: number;
  pageSize: number;
};

// Drag and keyboard moves need the allowed starts and versions. Keep
// contact details and the guest's private receipt in the appointment view.
export type GridMeeting = Pick<
  Booking,
  | "uid"
  | "title"
  | "lengthInMinutes"
  | "eventTypeId"
  | "hostIds"
  | "version"
  | "timeZone"
  | "start"
  | "end"
  | "status"
  | "timeOptions"
  | "replacementOptions"
> & {
  attendee: Pick<Booking["attendee"], "name" | "timeZone">;
  multi: boolean;
};
export type GridLink = Pick<
  EventType,
  | "id"
  | "title"
  | "color"
  | "scheduleId"
  | "mode"
  | "enabled"
  | "teamId"
  | "version"
  | "timeZone"
  | "options"
  | "lengthInMinutes"
  | "lengthInMinutesOptions"
  | "hostIds"
>;
export type BookingGrid = { view: "calendar"; bookings: GridMeeting[]; links: GridLink[] };
export type BookingExport = { view: "export"; csv: string; total: number };
export type CalendarData = BookingIndex & Pick<BookingGrid, "bookings" | "links">;
