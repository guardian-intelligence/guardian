import { createHash } from "node:crypto";
import * as v from "valibot";
import { idSchema, type Booking, type CalendarState } from "./model";
import { conflict, fail, parse, requireValue } from "./errors";
import { unknown, type Call } from "./request";
import type { Environment } from "./store.server";
import type { CopyItem, CopyList, Interval } from "./calendarModel";
import {
  DifferentCopy,
  type CalendarWriter,
  type ProposedCopy,
  type RemoteCopy,
} from "./googleCopy.server";

type Attempt = { action: "add" | "move" | "remove"; desired: ProposedCopy | null };
export type CopyRecord = {
  id: string;
  destination: string;
  remoteId: string;
  confirmed: RemoteCopy | null;
  attempt: Attempt | null;
  lease: { id: string; until: number } | null;
  changed: boolean;
};
type Auth = (state: CalendarState, now: number) => boolean;
const actionInput = v.strictObject({
  action: v.picklist(["add", "move", "remove", "check", "forget"]),
});
const interval = (b: Interval): Interval => ({ start: b.start, end: b.end });
const same = (a: ProposedCopy, b: ProposedCopy) =>
  a.start === b.start && a.end === b.end && a.stamp === b.stamp;
const unchanged = (a: RemoteCopy, b: RemoteCopy) => a.etag === b.etag && same(a, b);
const isCurrent = (b: Booking, now: number) =>
  b.status === "accepted" &&
  Date.parse(b.end) > now &&
  !b.seatUid &&
  !b.sequenceBooking &&
  !b.teamId &&
  b.hostIds.length === 1 &&
  b.hostIds[0] === "owner";

function item(
  b: Booking,
  r: CopyRecord | undefined,
  destination: string,
  now: number,
): CopyItem | undefined {
  const current = isCurrent(b, now) ? interval(b) : null;
  const saved = r?.confirmed ? interval(r.confirmed) : null;
  if (!current && !r?.attempt && !r?.changed && (!saved || Date.parse(saved.end) <= now)) return;
  const status: CopyItem["status"] =
    r && r.destination !== destination
      ? "differentCalendar"
      : r?.lease && r.lease.until > now
        ? "working"
        : r?.changed
          ? "forget"
          : r?.attempt
            ? "check"
            : !current
              ? "remove"
              : !saved
                ? "add"
                : saved.start === current.start && saved.end === current.end
                  ? "copied"
                  : "move";
  const revision = createHash("sha256")
    .update(JSON.stringify([b.uid, b.version, r, destination, status]))
    .digest("base64url");
  return { uid: b.uid, title: b.title, status, current, saved, revision };
}
function list(s: CalendarState, provider: CalendarWriter | undefined, now: number): CopyList {
  if (!provider) return { enabled: false, items: [] };
  const copies = new Map(s.calendarCopies.map((c) => [c.id, c]));
  const items = s.bookings.flatMap(
    (b) => item(b, copies.get(b.uid), provider.destination, now) ?? [],
  );
  const date = (r: CopyItem) => r.current?.start ?? r.saved?.start ?? "";
  items.sort((a, b) => date(a).localeCompare(date(b)) || a.uid.localeCompare(b.uid));
  return { enabled: true, items };
}

// Reconciliation only reads. Never replay a write on an uncertain reply.
// Compare the exact previous event, including the marker for this operation.
async function execute(
  provider: CalendarWriter,
  r: CopyRecord,
  check: boolean,
): Promise<RemoteCopy | null> {
  const { remoteId, confirmed: old } = r;
  const { action, desired } = r.attempt!;
  if (!check && action === "add") return provider.insert(remoteId, desired!);
  const found = await provider.inspect(remoteId);
  if (check) {
    if (found === "missing" && !old) return null;
    if (found === "deleted" && action === "remove") return null;
    if (typeof found === "string") throw new DifferentCopy();
    if (desired && same(found, desired)) return found;
    if (old && unchanged(found, old)) return old;
    throw new DifferentCopy();
  }
  if (!old || typeof found === "string" || !unchanged(found, old)) throw new DifferentCopy();
  if (action === "move") return provider.update(remoteId, desired!, old.etag);
  await provider.remove(remoteId, old.etag);
  return null;
}

export async function copyRequest(
  env: Environment,
  access: Auth,
  req: Pick<Call, "parts" | "method" | "headers" | "body">,
) {
  const provider = env.copies;
  function authorize(s: CalendarState) {
    const now = env.now?.() ?? Date.now();
    if (!access(s, now)) fail(401, "unauthorized", "Organizer access is required.");
    return now;
  }
  if (req.method === "GET" && req.parts.length === 3)
    return env.store.run("snapshot", (s) => list(s, provider, authorize(s)));
  if (req.method !== "POST" || req.parts.length !== 4) return unknown();

  // Persist the intention before I/O and release the database lock. A short
  // lease prevents two replicas from starting the same operation. A crashed
  // writer always leaves a read-only check as the next action.
  const plan = await env.store.run(true, (s) => {
    const now = authorize(s);
    if (!provider) return unknown();
    const id = parse(idSchema, req.parts[3]);
    const b = requireValue(s.bookings.find((x) => x.uid === id));
    const stored = s.calendarCopies.find((x) => x.id === id);
    const entry = requireValue(item(b, stored, provider.destination, now));
    const { action } = parse(actionInput, req.body);
    if (
      req.headers.get("if-match")?.replace(/^"|"$/g, "") !== entry.revision ||
      action !== entry.status
    )
      fail(412, "outdated", "The booking or calendar copy has changed. Review the current times.");
    // Forget detaches an unrecognized copy locally. It never removes or
    // overwrites the remote event, even if it now includes other attendees.
    if (action === "forget") {
      s.calendarCopies = s.calendarCopies.filter((x) => x.id !== id);
      return null;
    }
    const r: CopyRecord = stored ?? {
      id,
      destination: provider.destination,
      remoteId: "anveio" + crypto.randomUUID().replaceAll("-", ""),
      confirmed: null,
      attempt: null,
      lease: null,
      changed: false,
    };
    if (!stored) s.calendarCopies.push(r);
    const lease = crypto.randomUUID();
    r.lease = { id: lease, until: now + 30000 };
    if (action !== "check") {
      r.attempt = {
        action,
        desired: entry.current ? { ...entry.current, stamp: crypto.randomUUID() } : null,
      };
    }
    return { r, lease, action };
  });
  if (!plan) return { forgotten: true };
  let result: RemoteCopy | null = null;
  let failure: "changed" | "unknown" | undefined;
  try {
    result = await execute(provider!, plan.r, plan.action === "check");
  } catch (err) {
    failure = err instanceof DifferentCopy ? "changed" : "unknown";
  }

  await env.store.run(true, (s) => {
    const r = s.calendarCopies.find((x) => x.id === plan.r.id);
    if (!r || r.lease?.id !== plan.lease) conflict("Check this calendar copy again.");
    r.lease = null;
    if (failure) {
      if (failure === "changed") r.changed = true;
      return;
    }
    if (!result && r.attempt?.action === "remove") {
      s.calendarCopies = s.calendarCopies.filter((x) => x !== r);
    } else {
      // An unacknowledged first insert retains its stable ID even after
      // an empty read. A later retry cannot create a second independent copy.
      r.confirmed = result;
      r.attempt = null;
    }
  });
  if (failure === "changed")
    fail(409, "copy_changed", "The external copy is different. Review it in Google Calendar.");
  if (failure)
    fail(
      503,
      "copy_unverified",
      "Couldn’t verify the calendar copy. Check its status before trying again.",
    );
  return { updated: true };
}
