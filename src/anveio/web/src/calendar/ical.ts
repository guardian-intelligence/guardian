import { displayText } from "./clipText";
import type { GuestBooking } from "./model";

const stamp = (s: string) => s.replace(/[-:]/g, "").replace(/\.\d{3}Z/, "Z");
function escapeText(s: string) {
  return (
    displayText(s)
      // RFC 5545 §3.1 excludes ASCII control characters except for
      // whitespace. Newlines are represented with a literal escape below.
      .replace(/[^\t\r\n\x20-\x7e\u0080-\uffff]/g, " ")
      .replace(/\\/g, "\\\\")
      .replace(/\r\n|\n|\r/g, "\\n")
      .replace(/([,;])/g, "\\$1")
  );
}
// RFC 5545 counts octets including the continuation space. Split on
// Unicode scalar boundaries so non-ASCII names survive import.
function fold(row: string) {
  const encoder = new TextEncoder();
  let result = "",
    size = 0;
  for (const char of row) {
    const n = encoder.encode(char).length;
    if (size + n > 75) {
      result += "\r\n ";
      size = 1;
    }
    result += char;
    size += n;
  }
  return result;
}
export type CalendarEntry = Pick<
  GuestBooking,
  | "uid"
  | "title"
  | "description"
  | "start"
  | "end"
  | "location"
  | "updatedAt"
  | "version"
  | "status"
> & { private?: boolean; transparent?: boolean; relatedTo?: string };
export function calendarFile(b: CalendarEntry) {
  return calendarBundle([b]);
}
export function calendarBundle(items: CalendarEntry[], name?: string) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Anveio//Calendar//EN",
    "CALSCALE:GREGORIAN",
    ...(name ? ["X-WR-CALNAME:" + escapeText(name)] : []),
    ...items.flatMap((b) => [
      "BEGIN:VEVENT",
      "UID:" + b.uid + "@anveio.com",
      "SEQUENCE:" + b.version,
      "DTSTAMP:" + stamp(b.updatedAt),
      "DTSTART:" + stamp(b.start),
      "DTEND:" + stamp(b.end),
      ...(b.private ? ["CLASS:PRIVATE"] : []),
      ...(b.transparent ? ["TRANSP:TRANSPARENT"] : []),
      ...(b.relatedTo ? ["RELATED-TO:" + b.relatedTo + "@anveio.com"] : []),
      "SUMMARY:" + escapeText(b.title),
      "DESCRIPTION:" + escapeText(b.description),
      "LOCATION:" + escapeText(b.location),
      "STATUS:" +
        (b.status === "accepted"
          ? "CONFIRMED"
          : b.status === "pending"
            ? "TENTATIVE"
            : "CANCELLED"),
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
    "",
  ];
  return lines.map(fold).join("\r\n");
}
type CalendarDraft = Pick<CalendarEntry, "start" | "end" | "title" | "description" | "location">;
export function composeLinks(b: CalendarDraft) {
  const google = new URLSearchParams({
    action: "TEMPLATE",
    text: b.title,
    dates: stamp(b.start) + "/" + stamp(b.end),
    details: b.description,
    location: b.location,
  });
  const ms = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: b.title,
    startdt: b.start,
    enddt: b.end,
    body: b.description,
    location: b.location,
  });
  return {
    google: "https://calendar.google.com/calendar/render?" + google,
    outlook: "https://outlook.live.com/calendar/0/deeplink/compose?" + ms,
    office: "https://outlook.office.com/calendar/0/deeplink/compose?" + ms,
  };
}
export function calendarLinks(b: CalendarEntry) {
  return {
    ...composeLinks(b),
    ics: "data:text/calendar;charset=utf-8," + encodeURIComponent(calendarFile(b)),
  };
}
export function csv(rows: string[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = /^\s*[=+@-]/.test(cell) ? "'" + cell : cell;
          return '"' + displayText(value).replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n");
}
