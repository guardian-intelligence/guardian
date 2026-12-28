import { createHash } from "node:crypto";
import * as v from "valibot";
import { instant } from "./model";
import type { Interval } from "./calendarModel";
import { providerJson } from "./providerJson.server";

export type ProposedCopy = Interval & { stamp: string };
export type RemoteCopy = ProposedCopy & { etag: string };
export type CalendarWriter = {
  destination: string;
  inspect: (id: string) => Promise<RemoteCopy | "missing" | "deleted">;
  insert: (id: string, desired: ProposedCopy) => Promise<RemoteCopy>;
  update: (id: string, desired: ProposedCopy, etag: string) => Promise<RemoteCopy>;
  remove: (id: string, etag: string) => Promise<void>;
};
export class DifferentCopy extends Error {}
const version = v.pipe(v.string(), v.regex(/^"[!#-~]{1,256}"$/));
const noList = v.optional(v.pipe(v.array(v.unknown()), v.maxLength(0)));
const time = v.object({ dateTime: instant, date: v.optional(v.never()) });
const record = v.object({
  kind: v.literal("calendar#event"),
  id: v.string(),
  etag: version,
  status: v.literal("confirmed"),
  visibility: v.literal("private"),
  summary: v.literal("Busy"),
  start: time,
  end: time,
  extendedProperties: v.object({
    private: v.object({ anveioStamp: v.pipe(v.string(), v.uuid()) }),
  }),
  attendeesOmitted: v.optional(v.literal(false)),
  attendees: noList,
  recurrence: noList,
  attachments: noList,
  recurringEventId: v.optional(v.never()),
  conferenceData: v.optional(v.never()),
  eventType: v.optional(v.literal("default")),
  transparency: v.optional(v.literal("opaque")),
  description: v.optional(v.literal("")),
  location: v.optional(v.literal("")),
});
const gone = v.object({
  kind: v.literal("calendar#event"),
  id: v.string(),
  status: v.literal("cancelled"),
});

function projection(id: string, raw: unknown, expected?: ProposedCopy): RemoteCopy {
  const result = v.safeParse(record, raw);
  if (!result.success) throw new DifferentCopy();
  const r = result.output;
  const stamp = r.extendedProperties.private.anveioStamp;
  const start = r.start.dateTime,
    end = r.end.dateTime;
  if (
    r.id !== id ||
    end <= start ||
    (expected && (expected.stamp !== stamp || start !== expected.start || end !== expected.end))
  )
    throw new DifferentCopy();
  return { stamp, start, end, etag: r.etag };
}

// Only a separately configured secondary calendar is writable. The ID,
// event ID and write condition never come from a request body or URL.
// https://developers.google.com/workspace/calendar/api/v3/reference/events
export function googleCopies(
  calendar: string,
  conflicts: string[],
  token: () => Promise<string>,
  send: typeof fetch = fetch,
): CalendarWriter {
  const name = calendar.trim().toLowerCase();
  if (
    !/^[a-z0-9][a-z0-9_.+-]{0,255}@group\.calendar\.google\.com$/.test(name) ||
    conflicts.some((x) => x.trim().toLowerCase() === name)
  )
    throw Error("Use a separate calendar for private copies.");
  const base =
    "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(name) + "/events";
  async function request(
    method: "GET" | "POST" | "PUT" | "DELETE",
    id: string,
    desired?: ProposedCopy,
    match?: string,
  ) {
    if (!/^anveio[a-f0-9]{32}$/.test(id)) throw new DifferentCopy();
    if ((method === "PUT" || method === "DELETE") && !v.is(version, match))
      throw new DifferentCopy();
    const value = (await token()).trim();
    if (!/^\S{1,8192}$/.test(value)) throw Error("Calendar connection unavailable");
    const url =
      base + (method === "POST" ? "" : "/" + id) + (method === "GET" ? "" : "?sendUpdates=none");
    return send(url, {
      method,
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(5000),
      headers: {
        authorization: "Bearer " + value,
        accept: "application/json",
        ...(match ? { "if-match": match } : {}),
        ...(desired ? { "content-type": "application/json" } : {}),
      },
      ...(desired
        ? {
            body: JSON.stringify({
              ...(method === "POST" ? { id } : {}),
              summary: "Busy",
              start: { dateTime: desired.start },
              end: { dateTime: desired.end },
              visibility: "private",
              transparency: "opaque",
              reminders: { useDefault: false },
              extendedProperties: { private: { anveioStamp: desired.stamp } },
            }),
          }
        : {}),
    });
  }
  async function write(method: "POST" | "PUT", id: string, desired: ProposedCopy, etag?: string) {
    const r = await request(method, id, desired, etag);
    if (r.status === 412) {
      await r.body?.cancel();
      throw new DifferentCopy();
    }
    return projection(id, await providerJson(r, 65536), desired);
  }
  return {
    destination: createHash("sha256").update(name).digest("hex"),
    async inspect(id) {
      const response = await request("GET", id);
      // A 404 can mean an inaccessible calendar. Never forget a known
      // copy on this status. A tombstone must match the object we own.
      if (response.status === 404) {
        await response.body?.cancel();
        return "missing";
      }
      const data = await providerJson(response, 65536);
      const tombstone = v.safeParse(gone, data);
      if (tombstone.success && tombstone.output.id === id) return "deleted";
      return projection(id, data);
    },
    insert: (id, desired) => write("POST", id, desired),
    update: (id, desired, etag) => write("PUT", id, desired, etag),
    async remove(id, etag) {
      const r = await request("DELETE", id, undefined, etag);
      await r.body?.cancel();
      if (r.status === 412) throw new DifferentCopy();
      if (r.status !== 204) throw Error("Removal not acknowledged");
    },
  };
}
