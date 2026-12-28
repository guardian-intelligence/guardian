import * as v from "valibot";
import { coalesce, type Interval } from "./calendarModel";
import { instant } from "./model";
import { providerJson } from "./providerJson.server";
import { fail } from "./errors";

export type FreeBusy = (range: Interval) => Promise<Interval[]>;
export function unavailable(): never {
  return fail(
    503,
    "calendar_unavailable",
    "We couldn’t check the organizer’s calendar. Please try again.",
  );
}

const calendar = v.object({
  errors: v.optional(v.pipe(v.array(v.unknown()), v.maxLength(0))),
  busy: v.pipe(v.array(v.object({ start: instant, end: instant })), v.maxLength(10000)),
});
const reply = v.object({
  kind: v.literal("calendar#freeBusy"),
  timeMin: instant,
  timeMax: instant,
  calendars: v.record(v.string(), calendar),
  groups: v.optional(v.record(v.string(), v.unknown())),
});
const maximum = 2 * 1024 * 1024;

// Only the process operator can supply calendar identifiers. Never accept a
// destination, token, URL or date range from an untrusted provider response.
// https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query
export function googleFreeBusy(
  ids: string[],
  token: () => Promise<string>,
  send: typeof fetch = fetch,
): FreeBusy {
  const selected = [...new Set(ids)];
  if (
    !selected.length ||
    selected.length > 50 ||
    selected.some(
      (id) => !/^\S{1,512}$/.test(id) || ["constructor", "__proto__", "prototype"].includes(id),
    )
  )
    unavailable();
  return async ({ start, end }) => {
    try {
      const bearer = (await token()).trim();
      if (!/^\S{1,8192}$/.test(bearer)) return unavailable();
      const response = await send("https://www.googleapis.com/calendar/v3/freeBusy", {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: {
          authorization: "Bearer " + bearer,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          timeMin: start,
          timeMax: end,
          timeZone: "UTC",
          items: selected.map((id) => ({ id })),
        }),
      });
      const data = v.parse(reply, await providerJson(response, maximum));
      if (
        data.timeMin !== start ||
        data.timeMax !== end ||
        Object.keys(data.groups ?? {}).length ||
        Object.keys(data.calendars).length !== selected.length
      )
        return unavailable();
      const ranges: Interval[] = [];
      for (const id of selected) {
        if (!Object.hasOwn(data.calendars, id)) return unavailable();
        for (const item of data.calendars[id]!.busy) {
          if (item.start >= item.end) return unavailable();
          if (item.start < end && item.end > start)
            ranges.push({
              start: item.start < start ? start : item.start,
              end: item.end > end ? end : item.end,
            });
        }
      }
      return coalesce(ranges);
    } catch {
      // Provider errors may contain account identifiers or authorization data.
      return unavailable();
    }
  };
}
