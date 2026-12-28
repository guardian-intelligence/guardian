import type { Booking } from "./model";
import { dateIn, dayAt, dayLabel, iso } from "./time";
import { insights } from "./reports";

export type Dimension = "startTime" | "createdAt" | "updatedAt";
export type MetricDates = {
  timeZone: string;
  dimension: Dimension;
  startDate: string;
  endDate: string;
};
export const metricDate = (b: Booking, range: MetricDates) =>
  dateIn(range.dimension === "startTime" ? b.start : b[range.dimension], range.timeZone);
const span = (start: string, end: string) =>
  1 + Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
export const measureNames = {
  created: "Bookings",
  scheduled: "Accepted",
  pending: "Pending",
  completed: "Completed",
  rescheduled: "Rescheduled",
  cancelled: "Canceled",
  rejected: "Declined",
  no_show: "Host no-shows",
  no_show_guest: "Guest no-shows",
  minutes: "Scheduled minutes",
};
export type Metric = keyof typeof measureNames;
export const measures = Object.keys(measureNames) as Metric[];

function totals() {
  return {
    created: 0,
    scheduled: 0,
    pending: 0,
    completed: 0,
    rescheduled: 0,
    cancelled: 0,
    rejected: 0,
    no_show: 0,
    no_show_guest: 0,
    minutes: 0,
  };
}
type Totals = ReturnType<typeof totals>;
function increment(out: Totals, b: Booking, now: string) {
  out.created++;
  if (b.status === "accepted") {
    out.scheduled++;
    out.minutes += b.lengthInMinutes;
    if (b.end <= now && !b.absent && !b.hostAbsent) out.completed++;
    if (b.hostAbsent) out.no_show++;
    if (b.absent || b.absentGuests?.length) out.no_show_guest++;
  } else out[b.status]++;
  if (b.history.some((h) => h.action === "reschedule")) out.rescheduled++;
}
export function includesMetric(row: Booking, key: Metric, now: number) {
  const values = totals();
  increment(values, row, iso(now));
  return values[key] > 0;
}
export function measure(rows: Booking[], dates: MetricDates, now: number) {
  const { timeZone, startDate, endDate } = dates;
  const previousRange = {
    startDate: dayAt(startDate, -span(startDate, endDate)),
    endDate: dayAt(startDate, -1),
  };
  const current = totals(),
    before = totals();
  const daily = new Map<string, Totals>();
  const members = new Map<string, { name: string; values: Totals }>();
  const included: Booking[] = [];
  const time = iso(now);
  for (const b of rows) {
    const date = metricDate(b, dates);
    if (date > endDate || date < previousRange.startDate) continue;
    if (date < startDate) {
      increment(before, b, time);
      continue;
    }
    included.push(b);
    increment(current, b, time);
    const bucket = daily.get(date) ?? totals();
    increment(bucket, b, time);
    daily.set(date, bucket);
    b.hostIds.forEach((id, i) => {
      const member = members.get(id) ?? { name: b.hostNames[i] ?? "Former host", values: totals() };
      increment(member.values, b, time);
      members.set(id, member);
    });
  }
  function kpi(name: Metric) {
    const old = before[name],
      count = current[name];
    return {
      count,
      previous: old,
      deltaPrevious: old ? Math.round((1000 * (count - old)) / old) / 10 : null,
    };
  }
  const metrics = Object.fromEntries(measures.map((key) => [key, kpi(key)])) as Record<
    Metric,
    ReturnType<typeof kpi>
  >;
  const today = dateIn(now, timeZone);
  const series = [];
  for (let date = startDate; date <= endDate; date = dayAt(date, 1)) {
    const entry = daily.get(date) ?? totals();
    const average = entry.scheduled ? Math.round((10 * entry.minutes) / entry.scheduled) / 10 : 0;
    series.push({ date, isToday: date === today, average, ...entry });
  }
  function rank(key: Metric, desc = true) {
    return [...members]
      .map(([userId, member]) => ({
        userId,
        user: { id: userId, name: member.name },
        count: member.values[key],
      }))
      .sort(
        (a, b) =>
          (desc ? b.count - a.count : a.count - b.count) || a.user.name.localeCompare(b.user.name),
      );
  }
  return {
    included,
    series,
    summary: insights(included, timeZone),
    kpi: { ...metrics, empty: !included.length, previousRange, rating: null, csat: null },
    trends: series.map((row) => ({
      formattedDateFull: row.date,
      isToday: row.isToday,
      Month: dayLabel(row.date, "month"),
      Created: row.created,
      Completed: row.completed,
      Rescheduled: row.rescheduled,
      Cancelled: row.cancelled,
      "No-Show (Host)": row.no_show,
      "No-Show (Guest)": row.no_show_guest,
    })),
    average: series.map((row) => ({
      Date: row.date,
      formattedDateFull: row.date,
      isToday: row.isToday,
      Average: row.average,
    })),
    members: {
      mostBookings: rank("created"),
      leastBookings: rank("created", false),
      mostCancelled: rank("cancelled"),
      mostCompleted: rank("completed"),
      leastCompleted: rank("completed", false),
      mostNoShow: rank("no_show"),
      highestRatings: [],
      lowestRatings: [],
    },
  };
}
