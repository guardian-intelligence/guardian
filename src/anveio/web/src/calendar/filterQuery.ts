import { dateIn, weekOffset, dayAt, monthAt } from "./time";
import type { Profile } from "./model";
import type { ViewFilter, Category } from "./viewModel";
import { invalid } from "./errors";

// A local grammar for common time and status filters. No network, provider
// credentials, probabilistic interpretation, or persistence of the prompt.
export function interpret(query: string, now: number, profile: Profile) {
  const day = dateIn(now, profile.timeZone);
  const week = dayAt(day, -weekOffset(day, profile.weekStart));
  const filters: ViewFilter[] = [];
  let rest = query.toLowerCase().trim().replaceAll(/\s+/g, " ");
  const take = (pattern: RegExp) => {
    const matched = pattern.exec(rest);
    if (matched) rest = rest.replace(pattern, " ").trim();
    return matched;
  };
  let category: Category = "All";
  const status = take(
    /\b(upcoming|future|past|previous|pending|unconfirmed|approved|confirmed|accepted|cancelled|canceled|declined|rejected|recurring|no[ -]shows?)\b/,
  )?.[1];
  if (status) {
    if (["upcoming", "future"].includes(status)) category = "Upcoming";
    else if (["past", "previous"].includes(status)) category = "Past";
    else if (status === "recurring") category = "Recurring";
    else if (status.startsWith("no"))
      filters.push({ id: "absent", type: "singleSelect", value: "yes" });
    else {
      const value = ["pending", "unconfirmed"].includes(status)
        ? "pending"
        : ["approved", "confirmed", "accepted"].includes(status)
          ? "accepted"
          : status.startsWith("cancel")
            ? "cancelled"
            : "rejected";
      filters.push({ id: "status", type: "multiSelect", value: [value] });
    }
  }
  const date = take(
    /\b(today|tomorrow|yesterday|(?:this|next|last) (?:week|month)|\d{4}-\d{2}-\d{2})\b/,
  )?.[1];
  if (date) {
    const offset = date.startsWith("last") ? -1 : date.startsWith("next") ? 1 : 0;
    let startDate = date,
      endDate = date;
    if (date.endsWith("week")) {
      startDate = dayAt(week, offset * 7);
      endDate = dayAt(startDate, 6);
    } else if (date.endsWith("month")) {
      startDate = monthAt(day, offset);
      endDate = dayAt(monthAt(startDate, 1), -1);
    } else if (["today", "tomorrow", "yesterday"].includes(date))
      startDate = endDate = dayAt(day, date === "tomorrow" ? 1 : date === "yesterday" ? -1 : 0);
    filters.push({ id: "startTime", type: "dateRange", value: { startDate, endDate } });
  }
  const duration = take(
    /\b(?:(over|under|at least|at most|exactly) )?(\d{1,4})[ -]?(?:minutes?|mins?)\b/,
  );
  if (duration)
    filters.push({
      id: "lengthInMinutes",
      type: "number",
      value: {
        operator:
          duration[1] === "over"
            ? "gt"
            : duration[1] === "under"
              ? "lt"
              : duration[1] === "at least"
                ? "gte"
                : duration[1] === "at most"
                  ? "lte"
                  : "eq",
        operand: Number(duration[2]),
      },
    });
  const guest = take(/\b(?:with|attendee) +(.+?)\s*$/)?.[1];
  if (guest)
    filters.push({
      id: guest.includes("@") ? "attendeeEmail" : "attendee",
      type: "text",
      value: { operator: "contains", operand: guest },
    });
  rest = rest
    .replaceAll(
      /\b(all|from|on|in|my|bookings?|appointments?|meetings?|show|me|for|calls?|and)\b/g,
      "",
    )
    .trim();
  if (rest || !(guest || duration || date || status))
    invalid("Try “pending bookings this week” or filter by date, status, guest or duration.");
  return [{ id: "category", type: "singleSelect", value: category } as ViewFilter, ...filters];
}
