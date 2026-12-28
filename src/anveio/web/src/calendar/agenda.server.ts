import { active, heldWindows, dateSchema, zoneSchema, type CalendarState } from "./model";
import { primaryId, externalCalendar, type Agenda, type AgendaBlock } from "./calendarModel";
import { presents } from "./eventModel";
import { offeredTimes } from "./optionHolds";
import { dayBoundary, dayAt, iso, MINUTE } from "./time";
import { invalid, parse } from "./errors";

// Only the authenticated organizer can request this projection. Busy-only
// sources have no event text. Keep hold IDs, notes and contacts out of it.
export function calendarAgenda(s: CalendarState, q: URLSearchParams, now: number): Agenda {
  const first = parse(dateSchema, q.get("dateFrom"));
  const last = parse(dateSchema, q.get("dateTo"));
  const zone = parse(zoneSchema, q.get("timeZone") ?? s.profile.timeZone);
  if (first > last || last > dayAt(first, 41)) invalid("Choose up to six weeks at a time.");
  const from = dayBoundary(first, zone),
    to = dayBoundary(dayAt(last, 1), zone);
  const blocks: AgendaBlock[] = [];
  const coverage: Agenda["coverage"] = [];
  if (from === to) return { blocks, coverage };
  const add = (
    start: number,
    end: number,
    kind: AgendaBlock["kind"],
    title: string,
    refs: Partial<Pick<AgendaBlock, "inviteId" | "bookingUid" | "expiresAt">> = {},
    scheduleId?: string | null,
  ) => {
    if (start >= to || end <= from || end <= start) return;
    if (blocks.length >= 5000) invalid("Choose a shorter date range to view busy times.");
    blocks.push({
      uid: "block-" + blocks.length,
      kind,
      title,
      start: iso(start),
      end: iso(end),
      ...refs,
      ...(scheduleId ? { scheduleId } : {}),
    });
  };
  const events = new Map(s.events.map((e) => [e.id, e]));
  const sources = new Map(s.calendarSources.filter((c) => c.selected).map((c) => [c.id, c]));
  for (const row of s.calendarEntries) {
    if (row.status === "cancelled") continue;
    const src = sources.get(row.sourceId);
    if (!src && row.sourceId !== primaryId) continue;
    add(Date.parse(row.start), Date.parse(row.end), "calendar", row.title, {}, src?.scheduleId);
  }
  for (const source of sources.values()) {
    const snapshot = source.snapshot;
    if (!snapshot) continue;
    if (snapshot.through && dayBoundary(dayAt(snapshot.through, 1), source.timeZone) < to)
      coverage.push({ name: source.name, through: snapshot.through });
    for (const item of snapshot.intervals)
      add(
        Date.parse(item.start),
        Date.parse(item.end),
        "imported",
        source.name,
        {},
        source.scheduleId,
      );
  }
  const feed = externalCalendar.get(s);
  if (feed) {
    feed.include(from, to);
    for (const row of feed.intervals)
      add(
        Math.max(from, Date.parse(row.start)),
        Math.min(to, Date.parse(row.end)),
        "google",
        "Google Calendar",
      );
  }
  for (const b of s.busy)
    add(Date.parse(b.start), Date.parse(b.end), "busy", b.title, {}, b.scheduleId);
  for (const a of s.away) {
    const local =
      s.schedules.find((row) => row.id === a.scheduleId)?.timeZone ?? s.profile.timeZone;
    add(
      dayBoundary(a.start, local),
      dayBoundary(dayAt(a.end, 1), local),
      "away",
      a.reason || "Out of office",
      {},
      a.scheduleId,
    );
  }
  for (const event of s.gatherings) {
    if (event.state !== "published" || !presents(event, "owner")) continue;
    for (const row of event.sessions)
      if (!row.cancelledAt)
        add(Date.parse(row.startTime), Date.parse(row.endTime), "event", event.title);
  }
  const current = iso(now);
  const pending = new Set<string>();
  for (const row of heldWindows(s.reservations)) {
    if (row.expiresAt <= current || !row.hostIds.includes("owner")) continue;
    const event = events.get(row.eventTypeId);
    pending.add(row.eventTypeId + " " + row.start);
    add(
      Date.parse(row.start) - row.before * MINUTE,
      Date.parse(row.end) + row.after * MINUTE,
      "hold",
      event?.title ?? "Booking in progress",
      {
        expiresAt: row.expiresAt,
        ...(event?.options && event.mode === "personal" ? { inviteId: event.id } : {}),
      },
    );
  }
  for (const row of offeredTimes(s, now)) {
    if (pending.has(row.eventTypeId + " " + iso(row.start))) continue;
    add(row.pre, row.post, "option", events.get(row.eventTypeId)!.title, {
      ...(row.bookingUid ? { bookingUid: row.bookingUid } : { inviteId: row.eventTypeId }),
      expiresAt: iso(row.expiresAt),
    });
  }
  for (const b of s.bookings) {
    if (!active(b) || !b.hostIds.includes("owner")) continue;
    const start = Date.parse(b.start),
      end = Date.parse(b.end);
    if (b.before) add(start - b.before * MINUTE, start, "buffer", b.title, { bookingUid: b.uid });
    if (b.after) add(end, end + b.after * MINUTE, "buffer", b.title, { bookingUid: b.uid });
  }
  blocks.sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
  return { blocks, coverage };
}
