import * as v from "valibot";
import { invalid, parse } from "./errors";
import { idSchema, type CalendarState } from "./model";
import { unknown, type Call } from "./request";
import { remaining } from "./proposals.server";
import { recentActivity, type ActivityItem, type ActivityPage } from "./activity";
const marker = v.strictObject({
  seen: v.pipe(
    v.array(
      v.strictObject({
        id: idSchema,
        version: v.pipe(
          v.number(),
          v.integer(),
          v.minValue(1),
          v.maxValue(Number.MAX_SAFE_INTEGER),
        ),
      }),
    ),
    v.minLength(1),
    v.maxLength(50),
  ),
});
export function ownerActivity(s: CalendarState, req: Call) {
  const rows = recentActivity(s, req.now);
  const count = () => rows.reduce((n, r) => n + Number(!r.read), 0);
  if (req.method === "PATCH") {
    const { seen } = parse(marker, req.body);
    const versions = new Map(seen.map((x) => [x.id, x.version]));
    if (versions.size !== seen.length) invalid("List each activity item only once.");
    let matched = 0;
    for (const r of rows) {
      if (versions.get(r.id) !== r.version) continue;
      r.read = true;
      matched++;
    }
    return { unread: count(), matched, skipped: seen.length - matched };
  }
  if (req.method !== "GET") return unknown();
  const view = req.q.get("view") ?? "all";
  if (view === "count") return { unread: count() };
  if (view !== "all" && view !== "unread") invalid("Choose all or unread activity.");
  const limit = Number(req.q.get("limit") ?? 15);
  const requested = Number(req.q.get("page") ?? 1);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isSafeInteger(requested) ||
    requested < 1
  )
    invalid("Check the page and limit.");
  const filtered = (view === "all" ? rows : rows.filter((r) => !r.read)).sort(
    (a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / limit));
  const page = Math.min(requested, pages);
  const items: ActivityItem[] = [];
  for (const row of filtered.slice((page - 1) * limit, page * limit)) {
    if (row.kind === "booking") {
      const b = s.bookings.find((b) => b.uid === row.id);
      if (b)
        items.push({
          ...row,
          name: b.attendee.name,
          title: b.title,
          start: b.start,
          end: b.end,
          status: b.status,
        });
    } else if (row.kind === "alternatives") {
      const suggestion = s.alternatives.find((item) => item.id === row.id);
      const e = suggestion && s.events.find((item) => item.id === suggestion.eventTypeId);
      if (e)
        items.push({ ...row, title: e.title, name: "Guest", eventTypeId: e.id, status: "pending" });
    } else {
      const p = s.proposals.find((p) => p.id === row.id);
      if (p) {
        const { possible, expired } = remaining(s, p, req.now);
        items.push({
          ...row,
          name: p.request.attendee.name,
          title: p.title,
          status: p.decision ?? (expired ? "expired" : possible.size ? "pending" : "unavailable"),
        });
      }
    }
  }
  return { unread: count(), items, page, pages, total: filtered.length } satisfies ActivityPage;
}
