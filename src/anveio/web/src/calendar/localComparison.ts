import { intersects, type Interval, type Snapshot } from "./calendarModel";
import { dayAt, dayBoundary, iso } from "./time";

// A negative match does not imply the person is free. Exports are snapshots,
// may have been filtered, and may be older than their latest appointments.
export type LocalCheck = { intervals: Interval[]; through: string | null; end: string | null };
export type LocalFlag = "busy" | "limited" | undefined;
export function localCheck(snapshot: Snapshot, zone: string): LocalCheck {
  const { intervals, through } = snapshot;
  return { intervals, through, end: through ? iso(dayBoundary(dayAt(through, 1), zone)) : null };
}
export function localFlag(check: LocalCheck | undefined, slot: Interval): LocalFlag {
  if (!check) return undefined;
  if (intersects(check.intervals, slot.start, slot.end)) return "busy";
  return check.end && slot.end > check.end ? "limited" : undefined;
}
export const flagText = { busy: "Busy", limited: "Unchecked" };
