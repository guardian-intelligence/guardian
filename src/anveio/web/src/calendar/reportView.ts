import * as v from "valibot";
import {
  dateSchema,
  idSchema,
  int,
  zoneSchema,
  type CalendarState,
  type ComposerSummary,
  type EventType,
  type Host,
} from "./model";
import { measures, type MetricDates } from "./metrics";

export interface ReportIndex extends Pick<ComposerSummary, "profile" | "pending"> {
  view: "insights";
  linkCount: number;
  events: (Pick<EventType, "id" | "title" | "mode" | "teamId"> & { oneOff: boolean })[];
  teams: Pick<CalendarState["teams"][number], "id" | "name" | "hostIds" | "timeZone">[];
  hosts: Pick<Host, "id" | "name">[];
}

export const reportQuery = v.strictObject({
  startDate: dateSchema,
  endDate: dateSchema,
  timeZone: zoneSchema,
  dimension: v.picklist(["createdAt", "startTime", "updatedAt"]),
  scope: v.optional(v.picklist(["user", "org", "team"]), "user"),
  selectedTeamId: v.optional(idSchema),
  eventTypeId: v.optional(idSchema),
  hostId: v.optional(v.union([v.literal("owner"), idSchema])),
  detail: v.optional(
    v.strictObject({ metric: v.picklist(measures), page: v.optional(int(1, 1000000), 1) }),
  ),
});
export type ReportQuery = v.InferInput<typeof reportQuery>;
export type PeriodQuery = MetricDates & Omit<ReportQuery, "detail">;
