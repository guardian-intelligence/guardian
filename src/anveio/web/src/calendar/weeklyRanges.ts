import { hm, minutes } from "./time";
export type Range = { startTime: string; endTime: string };
export type RangeId = { day: number; index: number };
export type Draft = { day: number; range: Range; from?: RangeId };
export type Source = { day: number; anchor: number } & (
  | { kind: "add" }
  | { kind: "move" | "start" | "end"; index: number; range: Range }
);
export function rowError(rows: Range[]) {
  const sorted = [...rows].sort((a, b) => a.startTime.localeCompare(b.startTime));
  if (sorted.some((r) => !r.startTime || !r.endTime || r.startTime >= r.endTime))
    return "Hours must end after they start.";
  if (sorted.some((r, i) => i > 0 && sorted[i - 1]!.endTime > r.startTime))
    return "Choose hours that do not overlap.";
  return "";
}
export function withRange(days: Range[][], draft: Draft) {
  const { from, range, day } = draft;
  const next = days.map((rows, i) =>
    i === from?.day ? rows.filter((_, j) => j !== from.index) : rows,
  );
  const target = [...next[day]!, range].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const error = target.length > 10 ? "Use up to ten intervals on one day." : rowError(target);
  next[day] = target;
  return { days: next, error };
}
const snap = (n: number) => Math.round(n / 15) * 15;
const bound = (minute: number, from = 0, to = 1440) => Math.min(to, Math.max(from, minute));
export function plotRange(source: Source, day: number, row: number): Draft {
  if (source.kind === "add") {
    const a = bound(snap(source.anchor));
    const b = bound(snap(row));
    const start = Math.min(a, b, 1425),
      end = Math.max(a, b, start + 15);
    return { day: source.day, range: { startTime: hm(start), endTime: hm(end) } };
  }
  const from = { day: source.day, index: source.index };
  let start = minutes(source.range.startTime),
    end = minutes(source.range.endTime);
  if (source.kind === "move") {
    const by = bound(snap(row - source.anchor), -start, 1440 - end);
    start += by;
    end += by;
  } else {
    day = source.day;
    if (source.kind === "start") start = bound(snap(row), 0, end - 1);
    else end = bound(snap(row), start + 1);
  }
  return { from, day, range: { startTime: hm(start), endTime: hm(end) } };
}

// Prefer a lunch break after the last range. If it ends at midnight,
// use an earlier gap instead. The editor still allows exact minutes.
export function suggestRange(rows: Range[], at?: number): Range {
  const after = Math.max(0, ...rows.map((r) => minutes(r.endTime)));
  const start =
    at === undefined
      ? after
        ? after + (after <= 1320 ? 60 : 0)
        : 540
      : bound(Math.floor(at / 15) * 15, 0, 1425);
  if (start < 1440) {
    const end = rows.length || at !== undefined ? Math.min(1440, start + 60) : 1020;
    const next = Math.min(end, ...rows.map((r) => minutes(r.startTime)).filter((t) => t > start));
    return { startTime: hm(start), endTime: hm(next) };
  }
  let cursor = 0;
  for (const row of [...rows].sort((a, b) => a.startTime.localeCompare(b.startTime))) {
    const stop = minutes(row.startTime);
    if (stop > cursor) return { startTime: hm(cursor), endTime: hm(Math.min(stop, cursor + 60)) };
    cursor = minutes(row.endTime);
  }
  return { startTime: "09:00", endTime: "10:00" };
}
