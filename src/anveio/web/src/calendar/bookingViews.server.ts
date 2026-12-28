import { active, distinctTags, type Booking, type CalendarState } from "./model";
import { type ProposalReview } from "./proposalModel";
import {
  bookingSearch,
  type BookingList,
  type BookingGrid,
  type BookingExport,
  type BookingIndex,
} from "./bookingViews";
import { filteredBookings } from "./viewModel";
import { parse } from "./errors";
import { validateFilters } from "./views";
import { dayAt, dayBoundary, iso } from "./time";
import { byDay, calendarPeriod } from "./bookingGrid";
import { deadline } from "./deadline";
import { csv } from "./ical";

export function bookingIndex(
  s: CalendarState,
  now: number,
  proposals: ProposalReview[],
  base: Pick<BookingIndex, "profile" | "pending" | "revision">,
): BookingIndex {
  const at = iso(now);
  const fields = new Map(proposals.length ? s.events.map((e) => [e.id, e.bookingFields]) : []);
  // Keep the native dropdown fast for a small account. Longer histories
  // use the same paged link search as the organizer's Links screen.
  const recent =
    s.events.length <= 50
      ? s.events
      : [...s.events]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
          .slice(0, 25);
  return {
    ...base,
    view: "bookings",
    savedViews: s.savedViews,
    viewDefaults: s.viewDefaults,
    teams: s.teams.map(({ id, slug, name }) => ({ id, slug, name })),
    hosts: s.hosts.map(({ id, name }) => ({ id, name })),
    schedules: s.schedules.map(({ id, isDefault, timeZone, name }) => ({
      id,
      isDefault,
      timeZone,
      name,
    })),
    tags: distinctTags(s.bookings.flatMap((b) => b.tags ?? [])),
    linkCount: s.events.length,
    events: recent.map(({ id, title }) => ({ id, title })),
    invites: s.events
      .filter((e) => e.options && !e.consumed && e.enabled && (deadline(e) ?? "") > at)
      .map(
        ({
          id,
          title,
          slug,
          teamId,
          version,
          mode,
          holdOptions,
          minimumBookingNotice,
          expiresAt,
          lengthInMinutes,
          options,
        }) => ({
          id,
          title,
          slug,
          teamId,
          version,
          mode,
          holdOptions,
          minimumBookingNotice,
          expiresAt,
          lengthInMinutes,
          options,
        }),
      ),
    proposals: proposals.map((p) => ({
      id: p.id,
      title: p.title,
      version: p.version,
      name: p.attendee.name,
      available: p.choices.filter((t) => t.available).length,
      total: p.choices.length,
      fields: (fields.get(p.eventTypeId) ?? []).map(({ slug, label }) => ({ slug, label })),
    })),
  };
}

function file(rows: Booking[]): BookingExport {
  return {
    view: "export",
    total: rows.length,
    csv: csv([
      ["Event", "Attendee", "Email", "Start (UTC)", "End (UTC)", "Status", "Hosts"],
      ...rows.map((r) => [
        r.title,
        r.attendee.name,
        r.attendee.email,
        r.start,
        r.end,
        r.status,
        r.hostNames.join(", "),
      ]),
    ]),
  };
}

export function bookingResults(
  s: CalendarState,
  now: number,
  body: unknown,
): BookingList | BookingGrid | BookingExport {
  const input = parse(bookingSearch, body);
  const zone = s.profile.timeZone;
  if (input.view === "list") {
    validateFilters(input.filters);
    const rows = filteredBookings(s.bookings, input, zone, now);
    const selected = new Set(input.filters.flatMap((f) => (f.id === "eventTypeId" ? f.value : [])));
    if (input.download) return file(rows);
    const { columnVisibility: visible, pageSize } = input;
    const page = Math.min(input.page, Math.max(1, Math.ceil(rows.length / pageSize)));
    return {
      view: "list",
      selectedLinks: selected.size
        ? s.events.filter((e) => selected.has(e.id)).map(({ id, title }) => ({ id, title }))
        : [],
      total: rows.length,
      page,
      pageSize,
      bookings: rows.slice((page - 1) * pageSize, page * pageSize).map((b) => ({
        uid: b.uid,
        title: b.title,
        name: b.attendee.name,
        guestTimeZone: b.attendee.timeZone,
        lengthInMinutes: b.lengthInMinutes,
        start: b.start,
        end: b.end,
        status: b.status,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
        absent: b.absent,
        ...(b.tags ? { tags: b.tags } : {}),
        ...(b.changeRequest ? { rescheduleUntil: b.changeRequest.expiresAt } : {}),
        ...(visible.attendeeEmail
          ? { contact: b.attendee.email || b.attendee.phoneNumber || "" }
          : {}),
        ...(visible.hosts ? { hostNames: b.hostNames } : {}),
        ...(visible.location ? { location: b.location } : {}),
      })),
    };
  }
  const days = calendarPeriod(input.date, input.span, s.profile.weekStart);
  const from = iso(dayBoundary(days[0]!, zone)),
    to = iso(dayBoundary(dayAt(days.at(-1)!, 1), zone));
  // A meeting may run through midnight. Include it once in the export and
  // let the client draw it on each day that it actually touches.
  const matches = s.bookings.filter(
    (b) =>
      b.start < to &&
      b.end > from &&
      (!input.link || b.eventTypeId === input.link) &&
      (input.cancelled || active(b)),
  );
  const items = byDay(matches, days, zone);
  const rows = [...new Map([...items.values()].flat().map((b) => [b.uid, b])).values()];
  if (input.download) return file(rows);
  const ids = new Set(rows.map((b) => b.eventTypeId));
  if (input.link) ids.add(input.link);
  return {
    view: "calendar",
    bookings: rows.map((b) => ({
      uid: b.uid,
      title: b.title,
      eventTypeId: b.eventTypeId,
      version: b.version,
      hostIds: b.hostIds,
      timeZone: b.timeZone,
      start: b.start,
      end: b.end,
      status: b.status,
      lengthInMinutes: b.lengthInMinutes,
      attendee: { name: b.attendee.name, timeZone: b.attendee.timeZone },
      multi: !!(b.seatUid || b.sequenceBooking || b.seriesId || b.discovery),
      ...(b.timeOptions ? { timeOptions: b.timeOptions } : {}),
      ...(b.replacementOptions ? { replacementOptions: b.replacementOptions } : {}),
    })),
    links: s.events
      .filter((e) => ids.has(e.id))
      .map(
        ({
          id,
          title,
          color,
          scheduleId,
          mode,
          enabled,
          teamId,
          version,
          timeZone,
          options,
          lengthInMinutes,
          lengthInMinutesOptions,
          hostIds,
        }) => ({
          id,
          title,
          color,
          scheduleId,
          mode,
          enabled,
          teamId,
          version,
          timeZone,
          options,
          lengthInMinutes,
          lengthInMinutesOptions,
          hostIds,
        }),
      ),
  };
}
