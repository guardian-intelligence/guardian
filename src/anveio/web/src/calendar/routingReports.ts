import * as v from "valibot";
import {
  dateSchema,
  idSchema,
  instant,
  int,
  line,
  type CalendarState,
  type Booking,
} from "./model";
import { invalid, parse, requireValue } from "./errors";
import { unknown } from "./request";
import { dateIn, dayAt, dayIndex, iso } from "./time";
import { bookingRoute } from "./routedHost";
import type { ResponseRow } from "./routingModel";

export function responseRows(s: CalendarState, id?: string): ResponseRow[] {
  const bookings = new Map(s.bookings.map((b) => [b.uid, b]));
  return s.routingEntries
    .filter((r) => !id || r.formId === id)
    .map((r) => {
      const b = r.bookingUids.length ? bookings.get(r.bookingUids[0]!) : null;
      return {
        ...r,
        bookingUid: b?.uid ?? null,
        bookingStatus: b?.status ?? null,
        bookingStartTime: b?.start ?? null,
        bookingEndTime: b?.end ?? null,
        hosts: b?.hostNames ?? [],
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function routingTrace(s: CalendarState, b: Booking) {
  const r = bookingRoute(s, b.uid);
  const steps =
    r?.checks.map(({ name, matched }, i) => ({
      message: name,
      round: "initial",
      domain: "form",
      step: "rule",
      timestamp: Date.parse(r.createdAt),
      data: { position: i + 1, matched },
    })) ?? [];
  const all = [
    ...steps,
    ...(r
      ? [
          {
            message: r.matched,
            round: "initial",
            domain: "form",
            step: "selection",
            timestamp: Date.parse(r.createdAt),
            data: { fallback: r.fallback, version: r.version, eventTypeId: r.eventTypeId },
          },
        ]
      : []),
    {
      message: b.hostNames.join(", "),
      round: "current",
      domain: "assignment",
      step: "hosts",
      timestamp: Date.parse(b.updatedAt),
      data: { hostIds: b.hostIds },
    },
  ];
  return {
    steps: all,
    groups: ["form", "assignment"]
      .map((domain) => ({
        domain,
        round: domain === "form" ? "initial" : "current",
        steps: all.filter((x) => x.domain === domain),
      }))
      .filter((g) => g.steps.length),
    formSubmission: r
      ? {
          form: { name: r.formName },
          responses: Object.entries(r.answers).map(([fieldId, v]) => ({
            fieldId,
            label: r.labels[fieldId],
            displayValue: String(v),
          })),
        }
      : null,
  };
}

const filters = {
  scope: v.optional(v.literal("user"), "user"),
  routingFormId: v.optional(idSchema),
};
const statsSchema = v.strictObject({
  ...filters,
  startDate: v.union([instant, dateSchema]),
  endDate: v.union([instant, dateSchema]),
  offset: v.optional(int(0, 100000000), 0),
  limit: v.optional(int(1, 100), 50),
  period: v.optional(v.picklist(["perDay", "perWeek", "perMonth"]), "perDay"),
  searchQuery: v.optional(line(255, 0), ""),
  columnFilters: v.optional(v.pipe(v.array(v.unknown()), v.maxLength(0))),
});
export function routingStats(s: CalendarState, metric: string, raw: unknown) {
  if (metric === "form-response-headers" || metric === "form-field-options") {
    const { routingFormId } = parse(v.strictObject(filters), raw);
    const forms = routingFormId
      ? [requireValue(s.routingForms.find((f) => f.id === routingFormId))]
      : s.routingForms;
    return forms.flatMap((f) =>
      f.fields.map(({ slug: id, type, label, options }) => ({
        id,
        label,
        formId: f.id,
        ...(metric === "form-field-options"
          ? { type, options: options.map((value) => ({ id: value, label: value })) }
          : {}),
      })),
    );
  }
  const input = parse(statsSchema, raw);
  const { startDate, endDate, offset, limit, period } = input;
  const lo = Date.parse(startDate),
    hi = Date.parse(endDate) + (endDate.length === 10 ? 86400000 - 1 : 0);
  if (lo > hi) invalid("Check the reporting range.");
  const rows = responseRows(s, input.routingFormId).filter(
    (r) => Date.parse(r.createdAt) >= lo && Date.parse(r.createdAt) <= hi,
  );
  const lost = rows.filter((r) => !r.bookingUid);
  if (metric === "forms-by-status")
    return {
      total: rows.length,
      totalWithoutBooking: lost.length,
      totalWithBooking: rows.length - lost.length,
      totalRouted: rows.filter((r) => r.eventTypeId).length,
      totalFallback: rows.filter((r) => r.fallback).length,
    };
  if (metric === "form-responses")
    return {
      total: rows.length,
      data: rows.slice(offset, offset + limit).map((r) => ({
        ...r,
        uuid: r.id,
        fields: Object.entries(r.answers).map(([fieldId, value]) => ({
          fieldId,
          valueString: typeof value === "number" ? null : String(value),
          valueNumber: typeof value === "number" ? value : null,
          valueStringArray: null,
        })),
      })),
    };
  if (metric === "failed-bookings-by-field") {
    const counts = new Map<string, Map<string, number>>();
    for (const row of lost)
      for (const [field, value] of Object.entries(row.answers)) {
        const map = counts.get(field) ?? new Map<string, number>();
        map.set(String(value), (map.get(String(value)) ?? 0) + 1);
        counts.set(field, map);
      }
    return Object.fromEntries([...counts].map(([k, m]) => [k, Object.fromEntries(m)]));
  }
  if (metric === "routed-to-per-period") {
    const ids = new Set(rows.flatMap((x) => x.bookingUids));
    const users = new Map<string, { id: string; name: string; totalBookings: number }>();
    const byPeriod = new Map<string, { userId: string; period_start: string; total: number }>();
    for (const booking of s.bookings) {
      if (!ids.has(booking.uid)) continue;
      const day = dateIn(booking.createdAt, "UTC");
      const date =
        period === "perMonth"
          ? day.slice(0, 7) + "-01"
          : period === "perWeek"
            ? dayAt(day, -((dayIndex(day) + 6) % 7))
            : day;
      const period_start = iso(Date.parse(date));
      booking.hostIds.forEach((id, i) => {
        const name = booking.hostNames[i]!;
        if (!name.toLowerCase().includes(input.searchQuery.toLowerCase())) return;
        const u = users.get(id) ?? { id, name, totalBookings: 0 };
        u.totalBookings++;
        users.set(id, u);
        const k = id + ":" + date;
        const x = byPeriod.get(k) ?? { userId: id, period_start, total: 0 };
        x.total++;
        byPeriod.set(k, x);
      });
    }
    const selected = [...users.values()]
      .sort((a, b) => b.totalBookings - a.totalBookings || a.name.localeCompare(b.name))
      .slice(0, limit);
    return {
      users: { data: selected },
      periodStats: {
        data: [...byPeriod.values()]
          .filter((v) => selected.some((u) => u.id === v.userId))
          .sort((a, b) => a.period_start.localeCompare(b.period_start)),
      },
    };
  }
  return unknown();
}
