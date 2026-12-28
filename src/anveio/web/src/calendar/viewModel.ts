import * as v from "valibot";
import { line, idSchema, int, dateSchema, active, tagKey, type Booking } from "./model";
import { dateIn, iso } from "./time";
export const categories = ["Upcoming", "Pending", "Recurring", "Past", "Cancelled", "All"] as const;
export const currentTable = "/bookings";
export const tableSchema = v.pipe(
  line(255),
  v.regex(/^\/bookings(?:\/(?:upcoming|pending|unconfirmed|past|cancelled|recurring|all))?$/),
);
export const columns = [
  "title",
  "attendee",
  "attendeeEmail",
  "location",
  "hosts",
  "startTime",
  "status",
  "lengthInMinutes",
  "createdAt",
  "updatedAt",
  "uid",
] as const;
const textFilter = v.strictObject({
  id: v.picklist(["title", "attendee", "attendeeEmail", "location", "uid"]),
  type: v.literal("text"),
  value: v.strictObject({
    operator: v.picklist(["contains", "notContains", "equals", "startsWith", "endsWith"]),
    operand: line(255),
  }),
});
const numberFilter = v.strictObject({
  id: v.literal("lengthInMinutes"),
  type: v.literal("number"),
  value: v.strictObject({
    operator: v.picklist(["gt", "gte", "lt", "lte", "eq"]),
    operand: int(0, 1440),
  }),
});
export const filterSchema = v.union([
  v.strictObject({
    id: v.literal("category"),
    type: v.literal("singleSelect"),
    value: v.picklist(categories),
  }),
  v.strictObject({
    id: v.picklist(["eventTypeId", "hostIds", "teamId", "status", "tags"]),
    type: v.literal("multiSelect"),
    value: v.pipe(v.array(line()), v.maxLength(100)),
  }),
  v.strictObject({
    id: v.literal("absent"),
    type: v.literal("singleSelect"),
    value: v.picklist(["yes", "no"]),
  }),
  v.strictObject({
    id: v.picklist(["startTime", "createdAt", "updatedAt"]),
    type: v.literal("dateRange"),
    value: v.strictObject({
      startDate: v.optional(dateSchema),
      endDate: v.optional(dateSchema),
      preset: v.optional(v.nullable(line(64))),
    }),
  }),
  textFilter,
  numberFilter,
]);
export type ViewFilter = v.InferOutput<typeof filterSchema>;
export type Category = (typeof categories)[number];
export const personalCriteria = {
  filters: v.optional(v.pipe(v.array(filterSchema), v.maxLength(50)), []),
  searchTerm: v.optional(v.nullable(line(255, 0)), null),
};
export const layout = {
  sorting: v.optional(
    v.pipe(
      v.array(v.strictObject({ id: v.picklist(columns), direction: v.picklist(["asc", "desc"]) })),
      v.maxLength(6),
    ),
    [],
  ),
  pageSize: v.optional(int(1, 250), 10),
  columnVisibility: v.optional(v.record(v.picklist(columns), v.boolean()), {}),
  columnSizing: v.optional(v.record(v.picklist(columns), int(40, 1000)), {}),
};
export const viewSchema = v.strictObject({
  scope: v.picklist(["USER", "TEAM"]),
  teamId: v.optional(v.nullable(idSchema), null),
  name: line(120),
  tableIdentifier: tableSchema,
  ...personalCriteria,
  ...layout,
});
export type View = v.InferOutput<typeof viewSchema> & {
  id: string;
  createdAt: string;
  updatedAt: string;
  version: number;
};
export type ViewOptions = Pick<
  View,
  "filters" | "searchTerm" | "sorting" | "pageSize" | "columnVisibility" | "columnSizing"
>;
export type ViewRef = { type: "system" | "user"; id: string };
export type ViewState = {
  savedViews: View[];
  viewDefaults: { id: string; view: ViewRef }[];
  viewShares: ({ id: string; tableIdentifier: string; expiresAt: string } & Pick<
    View,
    "filters" | "searchTerm"
  >)[];
};

export function presets(category: Category): ViewOptions {
  return {
    filters: [{ id: "category", type: "singleSelect", value: category }],
    searchTerm: "",
    sorting: [{ id: "startTime", direction: category === "Past" ? "desc" : "asc" }],
    pageSize: 10,
    columnSizing: {},
    columnVisibility: {},
  };
}

export function filteredBookings(
  rows: Booking[],
  criteria: ViewOptions,
  zone: string,
  now: number,
) {
  const at = iso(now);
  const search = criteria.searchTerm?.trim().toLowerCase();
  const column = (b: Booking, key: (typeof columns)[number]) =>
    key === "attendee"
      ? b.attendee.name
      : key === "attendeeEmail"
        ? b.attendee.email
        : key === "startTime"
          ? b.start
          : key === "hosts"
            ? b.hostNames.join(", ")
            : b[key];
  function matches(b: Booking, f: ViewFilter) {
    const { id, value } = f;
    if (f.type === "text") {
      const raw = String(column(b, f.id)).toLowerCase(),
        operand = f.value.operand.toLowerCase();
      switch (f.value.operator) {
        case "contains":
          return raw.includes(operand);
        case "equals":
          return raw === operand;
        case "notContains":
          return !raw.includes(operand);
        case "startsWith":
          return raw.startsWith(operand);
        case "endsWith":
          return raw.endsWith(operand);
      }
    }
    if (f.type === "number") {
      const n = f.value.operand,
        len = b.lengthInMinutes;
      switch (f.value.operator) {
        case "gt":
          return len > n;
        case "gte":
          return len >= n;
        case "lt":
          return len < n;
        case "lte":
          return len <= n;
        case "eq":
          return len === n;
      }
    }
    if (f.type === "dateRange") {
      const date = dateIn(f.id === "startTime" ? b.start : b[f.id], zone);
      return (
        (!f.value.startDate || date >= f.value.startDate) &&
        (!f.value.endDate || date <= f.value.endDate)
      );
    }
    if (f.type === "multiSelect")
      return (
        !f.value.length ||
        (f.id === "tags"
          ? (b.tags ?? []).some((t) => f.value.some((value) => tagKey(value) === tagKey(t)))
          : f.id === "hostIds"
            ? b.hostIds.some((h) => f.value.includes(h))
            : f.value.includes(b[f.id] ?? ""))
      );
    if (id === "absent") return b.absent === (value === "yes");
    switch (value) {
      case "Upcoming":
        return active(b) && b.end > at;
      case "Past":
        return active(b) && b.end <= at;
      case "Pending":
        return b.status === "pending";
      case "Cancelled":
        return !active(b);
      case "Recurring":
        return !!b.seriesId;
      default:
        return true;
    }
  }
  return rows
    .filter(
      (b) =>
        (!search ||
          [
            b.uid,
            b.attendee.name,
            b.attendee.email,
            b.title,
            b.location,
            ...b.hostNames,
            ...(b.tags ?? []),
            ...b.guests,
          ]
            .join(" ")
            .toLowerCase()
            .includes(search)) &&
        criteria.filters.every((f) => matches(b, f)),
    )
    .sort((a, b) => {
      for (const { id, direction } of criteria.sorting) {
        const left = column(a, id),
          right = column(b, id);
        const result =
          typeof left === "number" ? left - Number(right) : left.localeCompare(String(right));
        if (result) return (direction === "desc" ? -1 : 1) * result;
      }
      return a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid);
    });
}
