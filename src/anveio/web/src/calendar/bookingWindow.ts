import type { EventType } from "./model";
import { dayAt, dayIndex } from "./time";
import { invalid } from "./errors";

type Settings = Pick<EventType, "windowDays" | "from" | "to" | "bookingWindow">;
export const weekday = (day: string) => ![0, 6].includes(dayIndex(day));
export const rollingDays = 61;

export function normalizeWindow(e: Settings & Pick<EventType, "options" | "mode">) {
  const w = e.bookingWindow;
  if (!w) return;
  if (e.options || e.mode !== "personal")
    invalid("Use booking windows on a personal reusable link.");
  // Keep the legacy date bounds in agreement for recurrence and discovery.
  e.from = null;
  e.to = null;
  e.windowDays = 366;
  if (w.disabled) return;
  if (w.type === "range") {
    const first = w.value[0]!,
      last = w.value[1]!;
    if (first > last || last > dayAt(first, 365))
      invalid("Choose a date range of one to 366 days.");
    e.from = first;
    e.to = last;
    return;
  }
  if (w.rolling) {
    if (w.value > rollingDays) invalid("Choose up to 61 available dates.");
    e.windowDays = rollingDays;
  } else if (w.type === "businessDays") {
    if (w.value > 260) invalid("Choose up to 260 weekdays.");
  } else e.windowDays = w.value;
}

export function windowBounds(e: Settings, current: string) {
  const w = e.bookingWindow;
  if (w && !w.disabled) {
    if (w.type === "range") {
      const start = w.value[0]!;
      return { firstDay: start > current ? start : current, lastDay: w.value[1]! };
    }
    if (!w.rolling && w.type === "businessDays") {
      // Weekends don't consume the limit. If the organizer works on one
      // inside the resulting range it remains bookable.
      let left = w.value;
      for (let i = 0; i < 366; i++) {
        const lastDay = dayAt(current, i);
        if (weekday(lastDay) && --left === 0) return { firstDay: current, lastDay };
      }
      invalid("Choose up to 260 weekdays.");
    }
  }
  const end = dayAt(current, e.windowDays - 1);
  return {
    firstDay: e.from && e.from > current ? e.from : current,
    lastDay: e.to && e.to < end ? e.to : end,
  };
}
