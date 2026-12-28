import type { Booking } from "./model";
import { calendarBundle, calendarLinks, type CalendarEntry } from "./ical";
import { calendarDescription, calendarTitle, hostReminder, type InviteState } from "./inviteText";

// Materialize private calendar notes only for an organizer download.
// The booking's editable personal scratch note is never exported.
export function hostEntries(s: Pick<InviteState, "inviteRules">, b: Booking): CalendarEntry[] {
  const privateEvent = b.calendarPolicy?.hideCalendarEventDetails;
  const item: CalendarEntry = {
    uid: b.uid,
    version: b.version,
    updatedAt: b.updatedAt,
    start: b.start,
    end: b.end,
    status: b.status,
    title: privateEvent ? "Busy" : calendarTitle(b, "host"),
    description: privateEvent ? "" : calendarDescription(s, b, "host"),
    location: privateEvent ? "" : b.location,
    private: !!privateEvent,
  };
  const note = privateEvent ? "" : hostReminder(b);
  if (!note) return [item];
  if (b.calendarPolicy?.privateNoteMode === "duplicate_event")
    return [
      item,
      {
        ...item,
        uid: b.uid + "-private",
        title: "Private notes · " + item.title,
        private: true,
        transparent: true,
        relatedTo: b.uid,
        description: note,
        location: "",
      },
    ];
  return [
    { ...item, private: true, description: [item.description, note].filter(Boolean).join("\n\n") },
  ];
}
export function hostLinks(s: Pick<InviteState, "inviteRules">, b: Booking) {
  const entries = hostEntries(s, b);
  // External compose URLs are ordinary descriptions without private notes.
  const links = calendarLinks({
    ...entries[0]!,
    description: b.calendarPolicy?.hideCalendarEventDetails
      ? ""
      : calendarDescription(s, b, "host"),
  });
  return {
    ...links,
    ics: "data:text/calendar;charset=utf-8," + encodeURIComponent(calendarBundle(entries)),
  };
}
