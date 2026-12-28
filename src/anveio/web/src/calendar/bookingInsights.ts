import * as v from "valibot";
import { idSchema, line, zoneSchema, type CalendarState } from "./model";
import { invalid, parse, requireValue } from "./errors";
import { measure, type MetricDates } from "./metrics";
import { dateIn, dayAt } from "./time";
import { filterSchema, filteredBookings, presets } from "./viewModel";
import { validateFilters } from "./views";
import { unknown } from "./request";

const types = {
  dr: "dateRange",
  ms: "multiSelect",
  ss: "singleSelect",
  t: "text",
  n: "number",
} as const;
const schema = v.strictObject({
  scope: v.picklist(["user", "org", "team"]),
  selectedTeamId: v.optional(idSchema),
  timeZone: zoneSchema,
  columnFilters: v.optional(
    v.pipe(
      v.array(
        v.strictObject({
          id: line(100),
          value: v.strictObject({
            type: v.picklist(["dr", "ms", "ss", "t", "n"]),
            data: v.unknown(),
          }),
        }),
      ),
      v.maxLength(50),
    ),
    [],
  ),
});

export function bookingInsights(s: CalendarState, action: string, body: unknown, now: number) {
  const { scope, selectedTeamId, timeZone, columnFilters } = parse(schema, body);
  if ((scope === "team") !== !!selectedTeamId) invalid("Only team scope requires a team.");
  if (selectedTeamId) requireValue(s.teams.find((t) => t.id === selectedTeamId));
  const applicable = s.bookings.filter(
    (b) =>
      scope === "org" ||
      (scope === "team" ? b.teamId === selectedTeamId : b.hostIds.includes("owner")),
  );
  const filters = validateFilters(
    columnFilters.map(({ id, value }) =>
      parse(filterSchema, { id, type: types[value.type], value: value.data }),
    ),
  );
  const range = filters.find((f) => f.type === "dateRange");
  const last = dateIn(now, timeZone);
  const endDate = range?.value.endDate ?? last;
  const startDate = range?.value.startDate ?? dayAt(endDate, -29);
  const dates: MetricDates = { timeZone, dimension: range?.id ?? "createdAt", startDate, endDate };
  if (startDate > endDate || endDate > dayAt(startDate, 365))
    invalid("Choose an ordered period of up to 366 days.");
  const rows = filteredBookings(
    applicable,
    { ...presets("All"), filters: filters.filter((f) => f !== range) },
    timeZone,
    now,
  );
  const result = measure(rows, dates, now);
  switch (action) {
    case "kpi-stats":
      return result.kpi;
    case "members":
      return result.members;
    case "event-trends":
      return result.trends;
    case "average-duration":
      return result.average;
    default:
      return unknown();
  }
}
