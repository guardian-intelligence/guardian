import * as v from "valibot";
import { candidates, choose, zoneFor, type PlannedTime } from "./availability";
import { eventBy } from "./events";
import { CalendarError, conflict, fail, invalid, parse, requireValue } from "./errors";
import {
  instant,
  int,
  type CalendarState,
  type EventType,
  type Reservation,
  type ReviewedMeeting,
  type SeriesReview,
} from "./model";
import { countQuery, single, type Call } from "./request";
import { routedEntry, eligibleForRoute } from "./routedHost";
import { dateIn, dayAt, instants, iso, MINUTE, nthDate, validDay, wall } from "./time";

type HeldSeries = Reservation & { series: SeriesReview };
const update = v.union([
  v.strictObject({ occurrence: int(2, 52), start: v.nullable(instant) }),
  v.strictObject({ recurrenceCount: int(1, 52) }),
  v.strictObject({}),
]);
function heldMinutes(r: Reservation) {
  return (Date.parse(r.end) - Date.parse(r.start)) / MINUTE;
}
function prior(r: Reservation, dates: ReviewedMeeting[], except = 0): PlannedTime[] {
  return dates.flatMap(({ number, held, start, end }) =>
    number === except || !held || !start || !end
      ? []
      : [
          {
            uid: r.uid + "/" + number,
            eventTypeId: r.eventTypeId,
            start,
            end,
            hostIds: r.hostIds,
            before: r.before,
            after: r.after,
            lengthInMinutes: heldMinutes(r),
          },
        ],
  );
}
export function reviewSeries(
  s: CalendarState,
  e: EventType,
  r: Reservation,
  now: number,
  count: number,
  change?: { occurrence: number; start: string | null },
): SeriesReview {
  if (!e.recurrence || e.mode !== "personal" || e.seats || count > e.recurrence.occurrences)
    invalid("Choose a personal recurring link and an allowed number of meetings.");
  const timeZone = zoneFor(s, e);
  const local = wall(r.start, timeZone);
  const meetings: ReviewedMeeting[] = [];
  const length = heldMinutes(r);
  for (let i = 0; i < count; i++) {
    const date = nthDate(local.date, e.recurrence.frequency, i * e.recurrence.interval);
    if (!validDay(date)) invalid("This series extends past 2099. Choose fewer meetings.");
    const proposed = i === 0 ? Date.parse(r.start) : instants(date, local.time, timeZone)[0];
    const original = proposed === undefined ? null : iso(proposed);
    const old = r.series?.meetings[i];
    const chosen = change?.occurrence === i + 1 ? change.start : old?.changed ? old.start : null;
    const start = chosen ?? original;
    let held = false;
    if (start) {
      try {
        choose(s, e, now, start, length, {
          repeat: i > 0,
          prior: prior(r, meetings),
          reservation: r.series ? r.uid : undefined,
          pinStart: !!old?.held && old.start === start,
        });
        held = true;
      } catch (err) {
        if (!(err instanceof CalendarError) || err.code !== "conflict" || !i) throw err;
      }
    }
    meetings.push({
      number: i + 1,
      date,
      time: local.time,
      start,
      end: start ? iso(Date.parse(start) + length * MINUTE) : null,
      changed: start !== original,
      held,
    });
  }
  return { timeZone, meetings };
}

// A replacement is always from the same link within three host-calendar
// days of the intended date. Consecutive weekly options cannot cross.
function options(
  s: CalendarState,
  e: EventType,
  r: HeldSeries,
  now: number,
  occurrence: number,
  date?: string,
) {
  const row = requireValue(r.series.meetings[occurrence - 1]);
  const from = dayAt(row.date, -3);
  const to = dayAt(row.date, 3);
  const selected = date ?? (row.start ? dateIn(row.start, r.series.timeZone) : row.date);
  if (!validDay(selected) || selected < from || selected > to)
    invalid("Choose a day in this meeting’s replacement window.");
  const times = candidates(s, e, now, selected, selected, heldMinutes(r), {
    repeat: true,
    reservation: r.uid,
    prior: prior(r, r.series.meetings, occurrence),
  }).map(({ start, end }) => ({ start, end }));
  return { occurrence, day: selected, from, to, times };
}
export function seriesAction(s: CalendarState, req: Call, r: Reservation) {
  const { now, headers, q, body, method } = req;
  if (!r.series) invalid("Hold a recurring schedule first.");
  const held = r as HeldSeries;
  const version = r.holdVersion ?? 1;
  const proof = headers.get("x-anveio-hold-version");
  if ((method === "PATCH" || proof !== null) && proof !== String(version))
    fail(412, "hold_changed", "Your schedule changed. Reload the held times.");
  const { e: original } = eventBy(
    s,
    { eventTypeId: r.eventTypeId, privateLinkId: r.privateLinkId ?? undefined },
    now,
  );
  const e = eligibleForRoute(original, routedEntry(s, original, r.routingFormResponseId, now));
  if (zoneFor(s, e) !== r.series.timeZone)
    conflict("The host time zone changed. Choose the first date again.");
  const count = r.series.meetings.length;
  if (method === "GET") {
    const n = countQuery(q, "occurrence", 0, 2, count);
    if (n < 2) invalid("Choose a later meeting in the series.");
    return options(s, e, held, now, n, single(q, "date"));
  }
  const input = parse(update, body);
  const change = "occurrence" in input ? input : undefined;
  if (change) {
    if (change.occurrence > count) invalid("Choose an occurrence in this series.");
    if (change.start) {
      const date = dateIn(change.start, r.series.timeZone);
      if (
        !options(s, e, held, now, change.occurrence, date).times.some(
          (t) => t.start === change.start,
        )
      )
        conflict("This replacement is no longer available. Choose another time.");
    }
  }
  const review = reviewSeries(
    s,
    e,
    r,
    now,
    "recurrenceCount" in input ? input.recurrenceCount : count,
    change,
  );
  if (change?.start && !review.meetings[change.occurrence - 1]?.held) conflict();
  r.series = review;
  r.holdVersion = version + 1;
  return undefined;
}
