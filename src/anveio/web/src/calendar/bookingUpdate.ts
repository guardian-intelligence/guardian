import { calendarFile } from "./ical";
import { escapeHtml } from "./emailSuggestions";
import type { LocalMessage } from "./emailDraft";
import { bookingPath, type Booking } from "./model";
import { rangeLabel } from "./time";

export function updateFields(b: Booking) {
  const confirmed = b.status === "accepted";
  return {
    place: confirmed && !!b.location && !b.calendarPolicy?.hideCalendarEventDetails,
    attachment: confirmed || b.status === "cancelled",
    receipt: confirmed || b.status === "pending",
  };
}

function heading(b: Booking) {
  switch (b.status) {
    case "pending":
      return "Awaiting confirmation";
    case "rejected":
      return "Meeting request declined";
    case "cancelled":
      return "Meeting cancelled";
    case "accepted": {
      const latest = b.history
        .filter((item) => ["confirm", "location", "reschedule"].includes(item.action))
        .at(-1);
      if (latest?.action === "location") return "Meeting details updated";
      if (latest?.action === "reschedule") return "Meeting rescheduled";
      return "Meeting confirmed";
    }
  }
}

// Build the update from a short allowlist. Calendar templates, notes, guest
// lists, contact fields, answers and action reasons can contain private text.
export function bookingUpdate(
  b: Booking,
  choices: { place: boolean; attachment: boolean; receipt: boolean; note?: string },
  origin: string,
): LocalMessage {
  const can = updateFields(b);
  const title = b.calendarPolicy?.hideCalendarEventDetails ? "Private meeting" : b.title;
  const location = can.place && choices.place ? b.location : "";
  const caption = heading(b);
  const subject = caption + " · " + title;
  const zone = b.attendee.timeZone;
  const rows = [
    "Hi " + b.attendee.name + ",",
    "",
    title,
    rangeLabel(b.start, b.end, zone),
    zone.replaceAll("_", " "),
    ...(location ? [location] : []),
  ];
  if (b.status === "accepted") rows.push("", caption + ".");
  if (b.status === "pending") rows.push("", "This time still needs approval.");
  if (b.status === "cancelled" || b.status === "rejected")
    rows.push("", "We won’t be meeting at this time.");
  const note = choices.note?.trim().replace(/\r\n?/g, "\n");
  if (note) rows.push("", ...note.split("\n"));
  if (can.receipt && choices.receipt) {
    const site = new URL(origin);
    if (
      site.origin !== "https://anveio.com" &&
      !(site.protocol === "http:" && site.hostname === "127.0.0.1")
    )
      throw new Error("Open this booking in Anveio Calendar.");
    rows.push(
      "",
      "Your private booking link. Please don’t forward it.",
      site.origin + bookingPath(b.receiptId),
    );
  }
  rows.push("", b.organizerName);
  const text = rows.join("\n");
  return {
    subject,
    text,
    html:
      '<div style="font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere">' +
      rows.map(escapeHtml).join("<br>") +
      "</div>",
    ...(can.attachment && choices.attachment
      ? {
          attachment: calendarFile({
            uid: b.uid,
            title,
            location,
            description: "",
            private: true,
            status: b.status,
            start: b.start,
            end: b.end,
            updatedAt: b.updatedAt,
            version: b.version,
          }),
        }
      : {}),
  };
}
