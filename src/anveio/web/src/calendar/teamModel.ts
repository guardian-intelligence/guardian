import * as v from "valibot";
import { weekdays } from "./time";
import {
  idSchema,
  int,
  line,
  notes,
  zoneSchema,
  slugSchema,
  instant,
  limitsSchema,
  type Limits,
  type EventType,
} from "./model";

const ids = v.pipe(
  v.array(idSchema),
  v.maxLength(100),
  v.check((items) => new Set(items).size === items.length, "Choose each host once."),
);
export const teamSchema = v.strictObject({
  name: line(155),
  slug: slugSchema,
  bio: v.optional(notes, ""),
  timeZone: zoneSchema,
  weekStart: v.optional(v.picklist(weekdays), "Sunday"),
  theme: v.optional(v.picklist(["light", "dark", "system"]), "system"),
  brandColor: v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i)), "#0c604e"),
  hostIds: v.optional(ids, []),
  bookingLimits: v.optional(limitsSchema, {}),
});
export type Team = v.InferOutput<typeof teamSchema> & { id: string; version: number };

const cap = v.optional(v.nullable(int(1, 100000)));
const capFields = { perDay: cap, perWeek: cap, perMonth: cap, perYear: cap };
export const capSchema = v.strictObject(capFields);
export type Allowance = v.InferOutput<typeof capSchema>;
export const capNames = {
  perDay: "day",
  perWeek: "week",
  perMonth: "month",
  perYear: "year",
} as const;
export const intervals = Object.keys(capNames) as (keyof typeof capNames)[];
export const poolSchema = v.strictObject({
  name: line(120),
  mode: v.picklist(["SHARED", "PER_EVENT"]),
  eventTypeIds: v.pipe(
    v.array(idSchema),
    v.minLength(1),
    v.maxLength(1000),
    v.check((ids) => new Set(ids).size === ids.length, "Choose each link once."),
  ),
  ...capFields,
});
export type Pool = v.InferOutput<typeof poolSchema> & {
  id: string;
  version: number;
  teamId: string;
  hostLimits: Record<string, Allowance>;
};
export const toCounts = (a: Allowance): Limits => ({
  day: a.perDay ?? 0,
  week: a.perWeek ?? 0,
  month: a.perMonth ?? 0,
  year: a.perYear ?? 0,
});
export function effectiveCap(pool: Pool, id: string, overall?: Limits) {
  const enforced: Allowance = {};
  for (const key of intervals) {
    const global = overall?.[capNames[key]];
    const requested = pool[key] ? (pool.hostLimits[id]?.[key] ?? pool[key]) : null;
    enforced[key] = requested && global ? Math.min(requested, global) : (requested ?? null);
  }
  return enforced;
}
export const absenceSchema = v.strictObject({
  start: instant,
  end: instant,
  notes: v.optional(notes, ""),
  reason: v.optional(
    v.picklist(["unspecified", "vacation", "travel", "sick", "public_holiday"]),
    "unspecified",
  ),
});
export type HostAbsence = v.InferOutput<typeof absenceSchema> & {
  id: string;
  hostId: string;
  teamId: string;
  version: number;
};
export type TeamState = {
  teams: Team[];
  bookingPools: Pool[];
  hostAbsences: HostAbsence[];
};
export function teamFor(
  state: Pick<TeamState, "teams">,
  event: { teamId?: string | null | undefined },
) {
  return event.teamId ? state.teams.find((t) => t.id === event.teamId) : undefined;
}
export function allHosts(e: Pick<EventType, "hostIds" | "fixedHostIds">) {
  return [...e.hostIds, ...(e.fixedHostIds ?? [])];
}
