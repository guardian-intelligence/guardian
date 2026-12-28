import { dayAt, dayIndex, monthAt } from "./time";

// Search only the currently displayed week for Home/End. Horizontal
// arrows can move into another month, even if it starts with a weekend.
// A sparse schedule can have whole months with no appointments.
export function adjacentDate(
  day: string,
  key: string,
  shift: boolean,
  weekStartsOn: number,
  min: string,
  max: string,
  enabled: (value: string) => boolean,
) {
  const valid = (value: string) => value >= min && value <= max;
  const scan = (start: string, delta: number, count: number) => {
    let current = start;
    for (let i = 0; i < count; i++) {
      if (valid(current) && enabled(current)) return current;
      if (delta > 0 ? current >= max : current <= min) break;
      current = dayAt(current, delta);
    }
    return "";
  };
  switch (key) {
    case "Home":
    case "End": {
      const start = dayAt(day, -((dayIndex(day) + 7 - weekStartsOn) % 7));
      return key === "Home" ? scan(start, 1, 7) : scan(dayAt(start, 6), -1, 7);
    }
    case "ArrowLeft":
      return scan(dayAt(day, -1), -1, 731);
    case "ArrowRight":
      return scan(dayAt(day, 1), 1, 731);
    case "ArrowUp":
      return scan(dayAt(day, -7), -7, 105);
    case "ArrowDown":
      return scan(dayAt(day, 7), 7, 105);
    case "PageUp":
    case "PageDown": {
      const delta = (key === "PageUp" ? -1 : 1) * (shift ? 12 : 1);
      const first = monthAt(day, delta);
      const last = dayAt(monthAt(first, 1), -1);
      if (first > max || last < min) return "";
      const n = Math.min(Number(day.slice(-2)), Number(last.slice(-2)));
      const target = dayAt(first, n - 1);
      const after = scan(target, 1, Number(last.slice(-2)) - n + 1);
      const before = scan(target, -1, n);
      if (!before || !after) return before || after;
      const later = Number(after.slice(-2)) - n;
      const earlier = n - Number(before.slice(-2));
      return later === earlier ? (delta > 0 ? after : before) : later < earlier ? after : before;
    }
    default:
      return undefined;
  }
}
