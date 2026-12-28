import * as v from "valibot";
import { offeredTimes } from "./optionHolds";
import {
  active,
  dateSchema,
  idSchema,
  instant,
  int,
  line,
  notes,
  zoneSchema,
  type CalendarState,
  type Booking,
} from "./model";
import { calendarBundle, type CalendarEntry } from "./ical";
import { hostEntries } from "./hostCalendar";
import { changeBooking } from "./bookings";
import { calendarAgenda } from "./agenda.server";
import { dateIn, dayAt, dayBoundary, iso } from "./time";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { checkVersion, unknown, type Call } from "./request";
import { readSnapshot } from "./importCalendar";
import {
  primaryId,
  externalCalendar,
  destination,
  coalesce,
  sourceIntervals,
  type CalendarSource,
  type CalendarInfo,
  type LocalCalendarEntry,
  type Interval,
} from "./calendarModel";

const details = {
  name: line(100),
  timeZone: zoneSchema,
  scheduleId: v.optional(v.nullable(idSchema), null),
  selected: v.optional(v.boolean(), true),
};
const snapshot = v.strictObject({
  through: v.nullable(dateSchema),
  considered: int(0, 5000),
  ignored: int(0, 5000),
  intervals: v.pipe(v.array(v.strictObject({ start: instant, end: instant })), v.maxLength(5000)),
});
const identify = v.strictObject({
  integration: v.picklist(["anveio", "ics-feed"]),
  externalId: line(),
});
const localSchema = v.strictObject({
  title: line(140),
  description: v.optional(notes, ""),
  location: v.optional(line(250, 0), ""),
  status: v.optional(v.picklist(["tentative", "confirmed", "cancelled"]), "confirmed"),
  start: instant,
  end: instant,
});
const patchSchema = v.strictObject({
  title: v.optional(line(140)),
  description: v.optional(notes),
  location: v.optional(line(250, 0)),
  status: v.optional(v.picklist(["tentative", "confirmed", "cancelled"])),
  start: v.optional(v.strictObject({ time: instant, timeZone: v.optional(zoneSchema) })),
  end: v.optional(v.strictObject({ time: instant, timeZone: v.optional(zoneSchema) })),
});

function sources(s: CalendarState): CalendarSource[] {
  return [
    {
      id: primaryId,
      name: "Anveio Calendar",
      integration: "anveio",
      timeZone: s.profile.timeZone,
      scheduleId: null,
      selected: true,
      version: 1,
      updatedAt: "",
      snapshot: null,
    },
    ...s.calendarSources,
  ];
}
function find(s: CalendarState, id: string) {
  return requireValue(
    sources(s).find((x) => x.id === id),
    "Calendar not found.",
  );
}
function selectSource(s: CalendarState, raw: unknown) {
  const { integration, externalId } = parse(identify, raw);
  return requireValue(sources(s).find((c) => c.integration === integration && c.id === externalId));
}
function assigned(s: CalendarState, id: string) {
  const assignments = new Map(s.calendarAssignments.map((a) => [a.id, a.sourceId]));
  return s.bookings.filter((b) => (assignments.get(b.uid) ?? primaryId) === id);
}
function info(s: CalendarState, src: CalendarSource): CalendarInfo {
  const { snapshot, ...summary } = src;
  return {
    ...summary,
    externalId: src.id,
    primary: src.id === primaryId,
    readOnly: !!snapshot,
    through: snapshot?.through ?? null,
    count: snapshot
      ? snapshot.intervals.length
      : sourceIntervals(s, src).length + assigned(s, src.id).filter(active).length,
  };
}
function summary(s: CalendarState) {
  const connectedCalendars = sources(s).map((src) => info(s, src));
  return {
    connectedCalendars,
    ...(externalCalendar.has(s) ? { externalConflictCheck: "google" } : {}),
    destinationCalendar: requireValue(connectedCalendars.find((c) => c.id === destination(s))),
  };
}
function localTimes(s: CalendarState, src: CalendarSource) {
  const rows = sourceIntervals(s, src);
  if (src.snapshot) return rows;
  const times: Interval[] = [
    ...rows,
    ...assigned(s, src.id)
      .filter(active)
      .map(({ start, end }) => ({ start, end })),
  ];
  if (src.id === primaryId) {
    times.push(...s.busy.map(({ start, end }) => ({ start, end })));
    for (const e of s.gatherings)
      if (e.state === "published")
        for (const x of e.sessions)
          if (!x.cancelledAt) times.push({ start: x.startTime, end: x.endTime });
    for (const a of s.away) {
      const zone = s.schedules.find((x) => x.id === a.scheduleId)?.timeZone ?? s.profile.timeZone;
      const start = midnight(a.start, zone),
        end = midnight(dayAt(a.end, 1), zone);
      times.push({ start, end });
    }
  }
  return coalesce(times);
}
function midnight(day: string, zone: string) {
  return iso(dayBoundary(day, zone));
}
function busyTimes(s: CalendarState, q: URLSearchParams, now: number) {
  const zone = parse(
    zoneSchema,
    q.get("timeZone") ?? q.get("loggedInUsersTz") ?? s.profile.timeZone,
  );
  const date = (key: string, after = false) => {
    const t = q.get(key);
    if (!t) invalid("Provide dateFrom and dateTo.");
    if (t.length !== 10) return parse(instant, t);
    return midnight(dayAt(parse(dateSchema, t), after ? 1 : 0), zone);
  };
  const from = date("dateFrom"),
    to = date("dateTo", true);
  if (from === to && q.get("dateFrom")?.length === 10 && q.get("dateTo") === q.get("dateFrom"))
    return [];
  if (from >= to || Date.parse(to) - Date.parse(from) > 367 * 86400000)
    invalid("Use a busy time window up to one year.");
  const ids = [...new Set(q.getAll("calendar").map((v) => v.split(",").at(-1)!))];
  const provider = externalCalendar.get(s);
  const items = ids.length
    ? ids.filter((id) => !provider || id !== "google").map((id) => find(s, id))
    : sources(s).filter((c) => c.selected);
  const ranges = items.flatMap((c) =>
    (c.id === primaryId
      ? coalesce([
          ...localTimes(s, c),
          ...offeredTimes(s, now).map((h) => ({ start: iso(h.pre), end: iso(h.post) })),
        ])
      : localTimes(s, c)
    )
      .filter((r) => r.start < to && r.end > from)
      .map(({ start, end }) => ({ start, end, source: c.id })),
  );
  if (provider && (!ids.length || ids.includes("google"))) {
    provider.include(Date.parse(from), Date.parse(to));
    for (const r of provider.intervals)
      if (r.start < to && r.end > from)
        ranges.push({
          start: r.start < from ? from : r.start,
          end: r.end > to ? to : r.end,
          source: "google",
        });
  }
  return ranges.sort((a, b) => a.start.localeCompare(b.start));
}
function checkSchedule(s: CalendarState, scheduleId: string | null) {
  if (scheduleId && !s.schedules.some((x) => x.id === scheduleId))
    invalid("Choose a schedule for conflict checks.");
}
function saveSource(s: CalendarState, req: Call, ics: boolean, old?: CalendarSource) {
  const { body, now } = req;
  if (old?.id === primaryId) conflict("The primary calendar uses your profile settings.");
  if (old) checkVersion(req, old.version);
  const previous = old
    ? { name: old.name, timeZone: old.timeZone, scheduleId: old.scheduleId, selected: old.selected }
    : { timeZone: s.profile.timeZone };
  const { externalId: _, snapshot: parsed, ical, allowEmpty, ...fields } = body;
  const config = parse(v.strictObject(details), { ...previous, ...fields });
  checkSchedule(s, config.scheduleId);
  let contents = old?.snapshot ?? null;
  if (ics) {
    if (ical !== undefined && parsed !== undefined)
      invalid("Provide either an iCalendar file or a busy snapshot.");
    if (ical !== undefined) contents = readSnapshot(parse(v.string(), ical), config.timeZone, now);
    if (parsed !== undefined) {
      contents = parse(snapshot, parsed);
      if (contents.intervals.some((r) => r.start >= r.end))
        invalid("An interval must end after its start.");
      contents.intervals = coalesce(contents.intervals);
    }
    if (!contents) invalid("Provide a local iCalendar snapshot. Network feeds are disabled.");
    if (old?.snapshot?.intervals.length && !contents.intervals.length && allowEmpty !== true)
      conflict("Confirm that you want to clear previously imported busy times.");
    if (old && ical === undefined && parsed === undefined && config.timeZone !== old.timeZone)
      invalid("Re-import the file to change its time zone.");
  } else if (ical !== undefined || parsed !== undefined)
    invalid("Import snapshots as a separate calendar.");
  if (
    sources(s).some((x) => x.id !== old?.id && x.name.toLowerCase() === config.name.toLowerCase())
  )
    conflict("That name is already in use.");
  if (!old && s.calendarSources.length >= 50) conflict("This workspace already has 50 calendars.");
  const row: CalendarSource = {
    ...config,
    id: old?.id ?? crypto.randomUUID(),
    integration: ics ? "ics-feed" : "anveio",
    version: (old?.version ?? 0) + 1,
    snapshot: contents,
    importedAt: ics
      ? ical !== undefined || parsed !== undefined
        ? iso(now)
        : (old?.importedAt ?? old?.updatedAt ?? iso(now))
      : null,
    updatedAt: iso(now),
  };
  if (old) Object.assign(old, row);
  else s.calendarSources.push(row);
  return info(s, row);
}
function exportFile(s: CalendarState, src: CalendarSource) {
  if (src.snapshot) invalid("A snapshot contains busy intervals only.");
  const entries: CalendarEntry[] = assigned(s, src.id).flatMap((b) => hostEntries(s, b));
  for (const x of s.calendarEntries)
    if (x.sourceId === src.id)
      entries.push({
        ...x,
        uid: x.id,
        status:
          x.status === "tentative"
            ? "pending"
            : x.status === "confirmed"
              ? "accepted"
              : "cancelled",
      });
  return { name: src.name, count: entries.length, ical: calendarBundle(entries, src.name) };
}
function localEntry(s: CalendarState, c: CalendarSource, req: Call) {
  if (c.snapshot) fail(403, "read_only", "Imported calendars contain busy intervals only.");
  const config = parse(localSchema, req.body);
  if (config.start >= config.end) invalid("Choose an end after the start.");
  const row: LocalCalendarEntry = {
    ...config,
    sourceId: c.id,
    id: crypto.randomUUID(),
    version: 1,
    updatedAt: iso(req.now),
  };
  s.calendarEntries.push(row);
  return row;
}
function readEntry(s: CalendarState, c: CalendarSource, x: Booking | LocalCalendarEntry) {
  const booked = "uid" in x;
  const timeZone = booked ? x.timeZone : c.timeZone;
  const item = booked ? hostEntries(s, x)[0]! : x;
  return {
    start: { time: x.start, timeZone },
    end: { time: x.end, timeZone },
    id: booked ? x.uid : x.id,
    version: x.version,
    title: item.title,
    description: item.description,
    location: item.location,
    status: booked
      ? x.status === "accepted"
        ? "confirmed"
        : x.status === "pending"
          ? "tentative"
          : "cancelled"
      : x.status,
    kind: booked ? "booking" : "local",
    source: { id: c.id, integration: c.integration },
  };
}
function unified(s: CalendarState, c: CalendarSource, uid: string, req: Call) {
  const existing = requireValue(
    s.calendarEntries.find((x) => x.sourceId === c.id && x.id === uid) ??
      assigned(s, c.id).find((x) => x.uid === uid),
  );
  checkVersion(req, existing.version);
  if (req.method === "GET") return readEntry(s, c, existing);
  const patch = parse(patchSchema, req.body);
  if (!Object.keys(patch).length) invalid("Provide at least one event change.");
  const start = patch.start?.time ?? existing.start,
    end = patch.end?.time ?? existing.end;
  if (start >= end) invalid("Choose an end after the start.");
  if ("uid" in existing) {
    if (
      patch.title !== undefined ||
      patch.description !== undefined ||
      patch.status === "tentative"
    )
      invalid("Update meeting details on the booking page.");
    if (end !== existing.end || start !== existing.start) {
      if (Date.parse(end) - Date.parse(start) !== existing.lengthInMinutes * 60000)
        invalid("Keep the original booking duration.");
      changeBooking(s, existing, "reschedule", { start }, req.now, true);
    }
    if (patch.location !== undefined)
      changeBooking(s, existing, "location", { location: patch.location }, req.now, true);
    if (patch.status === "cancelled") changeBooking(s, existing, "cancel", {}, req.now, true);
    if (patch.status === "confirmed" && existing.status !== "accepted")
      changeBooking(s, existing, "confirm", {}, req.now, true);
  } else {
    Object.assign(existing, {
      ...patch,
      start,
      end,
      updatedAt: iso(req.now),
      version: existing.version + 1,
    });
  }
  return readEntry(s, c, existing);
}
export function connectionRoutes(s: CalendarState, req: Call) {
  const { method, parts, body, q, now } = req;
  const [kind, id, op, uid, extra] = parts;
  if (extra) return unknown();
  if (kind === "selected-calendars" && !id && (method === "POST" || method === "DELETE")) {
    const c = selectSource(s, method === "POST" ? body : Object.fromEntries(q));
    if (c.id === primaryId) conflict("Anveio always checks local bookings.");
    checkVersion(req, c.version);
    c.selected = method === "POST";
    c.version++;
    c.updatedAt = iso(now);
    return { externalId: c.id, integration: c.integration, selected: c.selected };
  }
  if (kind === "destination-calendars" && method === "PUT" && !id) {
    const c = selectSource(s, body);
    if (c.snapshot) conflict("Choose a writable local calendar.");
    s.destinations = [{ id: "default", sourceId: c.id }];
    return info(s, c);
  }
  if (kind !== "calendars") return unknown();
  if (!id) {
    if (method === "GET")
      return {
        ...summary(s),
        ...(req.googleSync !== undefined ? { googleSync: req.googleSync } : {}),
        ...(req.privateCopies ? { privateCopies: "google" as const } : {}),
      };
    if (method === "POST") return saveSource(s, req, false);
    return unknown();
  }
  if (id === "agenda" && method === "GET" && !op) return calendarAgenda(s, q, now);
  if (id === "busy-times" && method === "GET" && !op) return busyTimes(s, q, now);
  if (id === "ics-feed" && op === "save" && method === "POST" && !uid) {
    const old =
      body.externalId === undefined ? undefined : find(s, parse(idSchema, body.externalId));
    if (old && !old.snapshot) invalid("Choose an existing imported calendar.");
    return saveSource(s, req, true, old);
  }
  if (op === "check" && method === "GET" && !uid) {
    if (id === "google") {
      const provider = externalCalendar.get(s);
      provider?.include(now, now + 1);
      return { connected: !!provider, readOnly: true, remote: !!provider };
    }
    const connections = sources(s).filter(
      (c) => c.integration === id && (!q.has("externalId") || q.get("externalId") === c.id),
    );
    if (!["ics-feed", "anveio"].includes(id)) return unknown();
    const expired = connections.filter(
      (c) => c.snapshot?.through && c.snapshot.through < dateIn(now, c.timeZone),
    );
    return {
      connected: !!connections.length,
      readOnly: id === "ics-feed",
      count: connections.length,
      expired: expired.map((c) => c.id),
      remote: false,
    };
  }
  if (op === "disconnect" && method === "POST" && !uid) {
    const c = find(s, parse(line(), body.id));
    checkVersion(req, c.version);
    if (c.integration !== id || c.id === primaryId) invalid("Choose a removable calendar.");
    if (
      destination(s) === c.id ||
      s.events.some((e) => e.destinationCalendar?.externalId === c.id) ||
      s.calendarAssignments.some((x) => x.sourceId === c.id) ||
      s.calendarEntries.some((x) => x.sourceId === c.id)
    )
      conflict(
        "A destination or calendar with saved entries cannot be removed. Turn off conflict checking instead.",
      );
    s.calendarSources = s.calendarSources.filter((x) => x.id !== c.id);
    return { id: c.id, disconnected: true };
  }
  const source = find(s, id);
  if (!op && method === "PATCH") return saveSource(s, req, !!source.snapshot, source);
  if (op === "export" && !uid && method === "GET") return exportFile(s, source);
  if (op === "events" && !uid) {
    if (method === "POST") return localEntry(s, source, req);
    if (method === "GET")
      return [...s.calendarEntries.filter((e) => e.sourceId === id), ...assigned(s, id)]
        .map((e) => readEntry(s, source, e))
        .sort((a, b) => a.start.time.localeCompare(b.start.time));
  }
  if (uid && ((op === "event" && method === "GET") || (op === "events" && method === "PATCH")))
    return unified(s, source, uid, req);
  return unknown();
}
