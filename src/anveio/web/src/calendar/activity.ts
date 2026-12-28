import { currentAlternatives } from "./alternatives";
import type { Booking, CalendarState, AlternativeTimes } from "./model";
import type { Proposal } from "./proposalModel";
import { iso } from "./time";

// Private owner activity. One pointer per booking, proposal or suggestion. Attendee
// data, answers, contact details and receipt links never enter this table.
export type ActivityRow = {
  id: string;
  kind: "booking" | "proposal" | "alternatives";
  version: number;
  action:
    | "accepted"
    | "pending"
    | "cancel"
    | "reschedule"
    | "request_withdrawn"
    | "suggested"
    | "proposed"
    | "withdrawn";
  at: string;
  previousStart?: string;
  read: boolean;
};
export type ActivityItem = ActivityRow & {
  name: string;
  title: string;
  status: string;
  eventTypeId?: string;
  start?: string;
  end?: string;
};
export type ActivityPage = {
  unread: number;
  items: ActivityItem[];
  page: number;
  pages: number;
  total: number;
};
export function recentActivity(s: CalendarState, now: number) {
  const cutoff = iso(now - 30 * 86400000);
  const suggestions = new Set(currentAlternatives(s, now).map((r) => r.id));
  return s.activity.filter(
    (row) => row.at > cutoff && (row.kind !== "alternatives" || suggestions.has(row.id)),
  );
}
function put(s: CalendarState, row: ActivityRow) {
  const i = s.activity.findIndex((a) => a.id === row.id);
  if (i === -1) s.activity.push(row);
  else if (s.activity[i]!.version < row.version) s.activity[i] = row;
}

export function incomingBooking(s: CalendarState, b: Booking, previousStart?: string) {
  if (!b.hostIds.includes("owner")) return;
  const action = b.history.at(-1)?.action;
  if (
    action !== "accepted" &&
    action !== "pending" &&
    action !== "cancel" &&
    action !== "reschedule" &&
    action !== "request_withdrawn"
  )
    return;
  put(s, {
    kind: "booking",
    id: b.uid,
    version: b.version,
    action,
    at: b.updatedAt,
    read: false,
    ...(action === "reschedule" && previousStart ? { previousStart } : {}),
  });
}
export function incomingProposal(s: CalendarState, p: Proposal) {
  put(s, {
    kind: "proposal",
    id: p.id,
    version: p.version,
    action: p.decision === "withdrawn" ? "withdrawn" : "proposed",
    at: p.updatedAt,
    read: false,
  });
}

export function incomingAlternatives(s: CalendarState, item: AlternativeTimes) {
  put(s, {
    kind: "alternatives",
    id: item.id,
    version: item.version,
    action: "suggested",
    at: item.createdAt,
    read: false,
  });
}
