import { createHash } from "node:crypto";
import { absenceImpact } from "./away";
import type { TimeOffReview } from "./model";
import { scheduleFor } from "./availability";
import { requireValue, parse, invalid, fail } from "./errors";
import { signal } from "./lifecycle";
import { awaySchema, type CalendarState, type Away } from "./model";
import { listAbsences } from "./reports";
import { checkVersion, unknown, type Call } from "./request";

// Compare exactly the calendar and choices reviewed in the dialog,
// independently of unrelated notes, changes to other guests and reads.
export function reviewAbsence(
  s: CalendarState,
  dates: Pick<Away, "scheduleId" | "start" | "end">,
  now: number,
): TimeOffReview {
  const impact = absenceImpact(s, dates, now);
  const meetings = impact.meetings.map(({ uid, title, start, end, attendee }) => ({
    uid,
    title,
    start,
    end,
    name: attendee.name,
  }));
  const zones = s.schedules
    .filter((e) => !dates.scheduleId || e.id === dates.scheduleId)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => [e.id, e.timeZone]);
  const items = [
    ...meetings.map((m) => JSON.stringify(m)),
    ...impact.options.map((o) => JSON.stringify(o)),
  ].sort();
  const revision = createHash("sha256")
    .update(JSON.stringify([dates.start, dates.end, dates.scheduleId ?? null, zones, items]))
    .digest("base64url");
  return { revision, meetings, options: impact.options };
}

export function absenceRoutes(s: CalendarState, req: Call) {
  const { parts, method, q, body, now } = req;
  const ref = parts[2];
  const saved = ref ? requireValue(s.away.find((a) => a.id === ref)) : undefined;
  if (method === "GET") return saved ?? listAbsences(s.away, q);
  if (saved) {
    if (method !== "PATCH" && method !== "DELETE") return unknown();
    const version = saved.version ?? 1;
    // Keep older clients working for private entries, but never carry an
    // unreviewed public notice into different dates in a competing edit.
    if (saved.notice || body.notice) {
      const match = req.headers.get("if-match");
      if (match !== String(version) && match !== '"' + version + '"')
        fail(412, "outdated", "Reload this time off before changing what guests see.");
    }
    checkVersion(req, version);
    if (method === "DELETE") {
      s.away = s.away.filter((a) => a !== saved);
      return { id: saved.id };
    }
  } else if (method !== "POST") return unknown();
  const { id: _id, version: _version, ...prior } = saved ?? { id: "", version: 0 };
  const item: Away = {
    ...parse(awaySchema, { ...prior, ...body }),
    id: saved?.id ?? crypto.randomUUID(),
    version: saved ? (saved.version ?? 1) + 1 : 1,
  };
  if (item.scheduleId) scheduleFor(s, item.scheduleId);
  if (item.end < item.start) invalid("Choose a last day on or after the first.");
  if (!saved) {
    // A retry after a lost response should not stack two copies of the
    // same closure or produce a second workflow preview.
    const duplicate = s.away.find(
      (a) =>
        a.start === item.start &&
        a.end === item.end &&
        a.scheduleId === item.scheduleId &&
        a.reason === item.reason &&
        a.notes === item.notes &&
        a.notice?.reason === item.notice?.reason &&
        a.notice?.note === item.notice?.note,
    );
    if (duplicate) return duplicate;
  }
  const revision = req.headers.get("x-anveio-time-off-review");
  if (revision !== null && revision !== reviewAbsence(s, item, now).revision)
    fail(
      409,
      "review_changed",
      "Your calendar changed. Review the new list before saving time off.",
    );
  if (saved) Object.assign(saved, item);
  else {
    s.away.push(item);
    signal(s, "OOO_CREATED", { start: item.start, end: item.end, reason: item.reason }, now);
  }
  return item;
}
