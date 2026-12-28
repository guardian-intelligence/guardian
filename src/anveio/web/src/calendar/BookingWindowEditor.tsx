import { dayAt, dayLabel, today, validDay } from "./time";
import { rollingDays, windowBounds } from "./bookingWindow";
import type { EventType } from "./model";
import { Toggle } from "./ui";

type Settings = Pick<EventType, "bookingWindow" | "windowDays" | "from" | "to" | "mode">;
type Props = { value: Settings; zone: string; update: (patch: Partial<Settings>) => void };

export function BookingWindowEditor({ value: e, zone, update }: Props) {
  const current = today(zone);
  const w = e.bookingWindow;
  const days = w && !w.disabled && w.type !== "range" ? w : null;
  const kind = w?.disabled
    ? "unlimited"
    : w?.type === "range"
      ? "range"
      : days?.rolling
        ? "available"
        : days?.type === "businessDays"
          ? "weekdays"
          : "days";
  const amount = days?.value ?? e.windowDays;
  const max = kind === "available" ? rollingDays : kind === "weekdays" ? 260 : 366;
  const valid = Number.isInteger(amount) && amount > 0 && amount <= max;
  const from = w && !w.disabled && w.type === "range" ? (w.value[0] ?? "") : (e.from ?? "");
  const to = w && !w.disabled && w.type === "range" ? (w.value[1] ?? "") : (e.to ?? "");

  function change(mode: string) {
    if (mode === "days") {
      update({ bookingWindow: null, windowDays: days?.value || 60, from: null, to: null });
    } else if (mode === "range") {
      const start = validDay(from) ? from : current;
      update({ bookingWindow: { type: "range", value: [start, to || dayAt(start, 29)] } });
    } else if (mode === "unlimited") {
      update({ bookingWindow: { disabled: true } });
    } else {
      const rolling = mode === "available";
      update({
        bookingWindow: {
          type: rolling ? "calendarDays" : "businessDays",
          value: rolling ? 3 : Math.min(260, amount || 10),
          rolling,
        },
      });
    }
  }
  function limit(value: number) {
    if (days) update({ bookingWindow: { ...days, value } });
    else update({ windowDays: value });
  }
  function date(start: string, end: string) {
    if (kind === "range") update({ bookingWindow: { type: "range", value: [start, end] } });
    else update({ bookingWindow: null, windowDays: amount, from: start || null, to: end || null });
  }

  return (
    <div className="av-stack av-window-editor">
      {e.mode === "personal" && (
        <label>
          Booking window
          <select value={kind} onChange={(ev) => change(ev.target.value)}>
            <option value="days">Next calendar days</option>
            <option value="weekdays">Next weekdays</option>
            <option value="available">Next dates with openings</option>
            <option value="range">Specific date range</option>
            <option value="unlimited">No cutoff</option>
          </select>
        </label>
      )}
      {kind !== "unlimited" && kind !== "range" && (
        <label>
          {kind === "available"
            ? "Available dates"
            : kind === "weekdays"
              ? "Number of weekdays"
              : "Days into the future"}
          <input
            type="number"
            min={1}
            max={max}
            value={amount || ""}
            onChange={(ev) => limit(+ev.target.value)}
          />
        </label>
      )}
      {(kind === "range" || kind === "days") && (
        <div className="av-window-bounds">
          <label>
            Start date
            <input type="date" value={from} onChange={(ev) => date(ev.target.value, to)} />
          </label>
          <label>
            End date
            <input type="date" value={to} onChange={(ev) => date(from, ev.target.value)} />
          </label>
        </div>
      )}
      {days?.rolling && (
        <Toggle
          label="Count weekdays only"
          hint="Weekend openings inside the window stay visible."
          checked={days.type === "businessDays"}
          onChange={(only) =>
            update({ bookingWindow: { ...days, type: only ? "businessDays" : "calendarDays" } })
          }
        />
      )}
      <small role="status">
        {kind === "unlimited"
          ? "No end date. The public page loads one year ahead."
          : kind === "range"
            ? validDay(from) && validDay(to) && from <= to && to <= dayAt(from, 365)
              ? "Includes both dates in " + zone.replaceAll("_", " ") + "."
              : "Choose a range of one to 366 days."
            : !valid
              ? "Enter a whole number from 1 to " + max + "."
              : kind === "available"
                ? "As dates fill up, the next openings appear automatically. Checks up to 61 days in " +
                  zone.replaceAll("_", " ") +
                  "."
                : kind === "weekdays"
                  ? "Through " +
                    dayLabel(windowBounds(e, current).lastDay, "compact") +
                    ". Weekend openings inside the window stay visible."
                  : "Counts today. Optional dates can narrow the window."}
      </small>
    </div>
  );
}
