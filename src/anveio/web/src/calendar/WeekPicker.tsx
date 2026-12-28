import { useState, useMemo, useRef, useLayoutEffect, type KeyboardEvent } from "react";
import { Check, ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { calendarAxis, calendarPeriod } from "./bookingGrid";
import { useData, useLiveChecks } from "./client";
import { draftParams, explanation, useInvitePreview, type Spacing } from "./InvitePreview";
import type { EventType, Profile } from "./model";
import type { InviteCheck } from "./restrictions";
import { clock, dateIn, dayAt, dayLabel, dayIndex, iso, MINUTE, today, weekdays } from "./time";
import { Modal, Loading, ErrorLine } from "./ui";

interface WeekProps {
  zone: string;
  day: string;
  weekStart: Profile["weekStart"];
  duration: number;
  spacing: Spacing;
  h24: boolean;
  existing?: EventType | undefined;
  chosen: string[];
  close: () => void;
  apply: (times: string[]) => void;
}

export default function WeekPicker({
  zone,
  day,
  weekStart,
  duration,
  spacing,
  h24,
  existing,
  chosen,
  close,
  apply,
}: WeekProps) {
  const min = today(zone),
    max = dayAt(min, 730);
  const [anchor, go] = useState(day < min || day > max ? min : day);
  const [step, change] = useState(30);
  const days = useMemo(() => calendarPeriod(anchor, "Week", weekStart), [anchor, weekStart]);
  const [picks, pick] = useState(chosen);
  const q = draftParams(duration, zone, spacing, existing);
  q.set("from", days[0]!);
  q.set("interval", String(step));
  const week = useData<InviteCheck[]>("invites/week?" + q, true);
  useLiveChecks(true, week.refresh);
  // Another day, week or step can hide a selected time. Recheck all picks
  // independently of the current viewport, including manually typed times.
  const check = useInvitePreview({
    enabled: true,
    duration,
    zone,
    existing,
    spacing,
    grid: [],
    chosen: picks,
    extra: [],
  });
  const visible = useMemo(() => new Map(week.data?.map((row) => [row.start, row])), [week.data]);
  const problem = (start: string) => {
    const row = check.index.get(start);
    const current = visible.get(start);
    return current && !current.available
      ? explanation(current)
      : row && !row.available
        ? explanation(row)
        : "";
  };
  const bad = picks.some((start) => problem(start) || !check.index.has(start));
  function toggle(start: string) {
    if (picks.includes(start)) pick(picks.filter((t) => t !== start));
    else if (picks.length < 3 && visible.get(start)?.available) pick([...picks, start].sort());
  }
  function refresh() {
    check.refresh();
    week.refresh();
  }
  const label = (start: string) =>
    dayLabel(dateIn(start, zone)) + " · " + clock(start, zone, h24, true);
  const missing = week.error || check.error;
  return (
    <Modal wide title="Pick times from a week" close={close}>
      <div className="av-pick-week">
        <div className="av-row av-wrap">
          <div className="av-actions">
            <button
              type="button"
              className="av-icon"
              aria-label="Previous week"
              disabled={days[0]! <= min}
              onClick={() => go(dayAt(days[0]!, -1))}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className="av-icon"
              aria-label="Next week"
              disabled={days[6]! >= max}
              onClick={() => go(dayAt(days[6]!, 1))}
            >
              <ChevronRight />
            </button>
            <button type="button" onClick={() => go(min)}>
              Today
            </button>
            <label className="av-go-date">
              {dayLabel(anchor, "month")}
              <input
                type="date"
                aria-label="Week containing"
                min={min}
                max={max}
                value={anchor}
                onChange={(e) => {
                  const date = e.target.value;
                  if (date >= min && date <= max) go(date);
                }}
              />
            </label>
          </div>
          <div className="av-actions">
            <select
              className="av-auto"
              aria-label="Show starts every"
              value={step}
              onChange={(ev) => change(+ev.target.value)}
            >
              {[15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  Every {n} min
                </option>
              ))}
            </select>
            <button type="button" className="av-icon" aria-label="Recheck times" onClick={refresh}>
              <RefreshCw />
            </button>
          </div>
        </div>
        <div className="av-actions av-week-key">
          <strong>
            {duration} min · {zone.replaceAll("_", " ")}
          </strong>
          <span>
            <i />
            Usual hours
          </span>
          <span>
            <i />
            Outside hours
          </span>
          <span>
            <i />
            Unavailable
          </span>
        </div>
        {week.data ? (
          <Choices
            key={days[0] + "/" + step}
            {...{ anchor, days, zone, h24, step, picks, visible, toggle, max }}
          />
        ) : week.error ? null : (
          <Loading />
        )}
        {missing && <ErrorLine>{missing}</ErrorLine>}
        <div className="av-row av-week-footer">
          <div>
            <strong role="status">
              {picks.length} of 3 selected{picks.length === 3 ? " · Remove one to change it" : ""}
            </strong>
            <div className="av-actions">
              {picks.map((t) => (
                <button
                  type="button"
                  key={t}
                  className="av-chip"
                  data-conflict={!!problem(t) || undefined}
                  onClick={() => toggle(t)}
                  aria-label={"Remove " + label(t)}
                >
                  {label(t)} <X />
                </button>
              ))}
            </div>
            {picks.map(
              (t) =>
                problem(t) && (
                  <small role="alert" key={t}>
                    {label(t)} · {problem(t)}
                  </small>
                ),
            )}
          </div>
          <button
            className="primary"
            type="button"
            disabled={!!missing || bad || (!picks.length && !chosen.length)}
            onClick={() => apply(picks)}
          >
            {picks.length ? (
              <>
                <Check />
                Use {picks.length === 1 ? "1 time" : picks.length + " times"}
              </>
            ) : (
              "Clear times"
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function shortReason(check?: InviteCheck) {
  if (!check) return "Unknown";
  switch (check.restrictions[0]) {
    case "PAST":
      return "Past";
    case "NOTICE":
      return "Too soon";
    case "AWAY":
      return "Time off";
    case "HOLD":
    case "PROPOSAL":
      return "Held";
    case "HOST_LIMIT":
    case "LINK_LIMIT":
    case "DURATION_LIMIT":
      return "Limit";
    case "COVERAGE":
      return "Refresh";
    default:
      return "Busy";
  }
}

type GridProps = Pick<WeekProps, "zone" | "h24"> & {
  anchor: string;
  days: string[];
  step: number;
  picks: string[];
  visible: Map<string, InviteCheck>;
  toggle: (t: string) => void;
  max: string;
};
function Choices({ anchor, days, zone, h24, step, picks, visible, toggle, max }: GridProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const { columns, ticks } = useMemo(() => calendarAxis(days, zone), [days, zone]);
  const rows = useMemo(
    () =>
      ticks.flatMap(({ minute, repeat }, i) =>
        minute % step === 0 ? [{ i, minute, repeat }] : [],
      ),
    [ticks, step],
  );
  const [cursor, setCursor] = useState(() => {
    const col = columns.find((c) => c.date === anchor) ?? columns[0]!;
    const selected = picks.find((p) => col.index.has(Date.parse(p)));
    const initial = selected
      ? col.index.get(Date.parse(selected))!
      : (rows.find((r) => r.minute === 540)?.i ?? 540);
    // A custom minute such as 23:59 may be beyond the last displayed
    // start. Keep the nearest real cell in the tab order.
    let best = Infinity,
      target: number | undefined;
    for (const c of [col, ...columns]) {
      for (const r of rows) {
        const t = c.times[r.i],
          distance = Math.abs(r.i - initial);
        if (t !== undefined && distance < best) {
          target = t;
          best = distance;
        }
      }
      if (target !== undefined) return target;
    }
    return undefined;
  });
  useLayoutEffect(() => {
    const box = wrapper.current,
      cell = box?.querySelector<HTMLElement>('button[tabindex="0"]');
    if (box && cell) {
      const a = cell.parentElement!.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const corner = box.querySelector("th")!.getBoundingClientRect();
      const before = Math.max(1, Math.floor((box.clientHeight - corner.height) / a.height / 2) - 1);
      const left = Math.floor((box.clientWidth - corner.width) / a.width / 2);
      box.scrollTop += a.top - b.top - corner.height - before * a.height;
      box.scrollLeft += a.left - b.left - corner.width - left * a.width;
    }
  }, []);
  function move(event: KeyboardEvent, row: number, col: number) {
    let dc = 0,
      dr = 0;
    switch (event.key) {
      case "ArrowLeft":
        dc = -1;
        break;
      case "ArrowRight":
        dc = 1;
        break;
      case "ArrowUp":
        dr = -1;
        break;
      case "ArrowDown":
        dr = 1;
        break;
      case "Home":
        row = -1;
        dr = 1;
        break;
      case "End":
        row = rows.length;
        dr = -1;
        break;
      default:
        return;
    }
    event.preventDefault();
    while (true) {
      row += dr;
      col += dc;
      const line = rows[row],
        column = columns[col];
      if (!line || !column) return;
      const next = column.times[line.i];
      if (next === undefined) continue;
      const cell = wrapper.current?.querySelector<HTMLButtonElement>(
        'button[data-time="' + next + '"]',
      );
      if (cell) {
        cell.focus({ preventScroll: true });
        cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      return;
    }
  }
  return (
    <div ref={wrapper} className="av-week-window">
      <table
        role="grid"
        aria-label="Time options"
        aria-description="Move with the arrow keys. Press Enter to add or remove a time."
      >
        <thead>
          <tr>
            <th scope="col">Time</th>
            {days.map((d) => (
              <th key={d} scope="col" aria-current={d === today(zone) ? "date" : undefined}>
                {weekdays[dayIndex(d)]!.slice(0, 3)} <strong>{Number(d.slice(-2))}</strong>
                {d.slice(-2) === "01" ? <small> {dayLabel(d, "month").slice(0, 3)}</small> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ i, minute, repeat }, row) => (
            <tr key={i}>
              <th scope="row">
                {clock(minute * MINUTE, "UTC", h24)}
                {repeat ? " ②" : ""}
              </th>
              {columns.map(({ times, date }, col) => {
                const t = times[i];
                if (t === undefined)
                  return <td className="av-week-gap" key={date} aria-label="No local time" />;
                const start = iso(t),
                  check = visible.get(start),
                  selected = picks.includes(start);
                const beyond = date > max,
                  available = !beyond && !!check?.available;
                const full = !selected && picks.length === 3;
                const name = dayLabel(date, "compact") + " · " + clock(t, zone, h24, true);
                const reason = beyond ? "Choose a date in the next two years" : explanation(check);
                const badge = available ? "" : beyond ? "Later" : shortReason(check);
                return (
                  <td key={date}>
                    <button
                      type="button"
                      tabIndex={cursor === t ? 0 : -1}
                      data-time={t}
                      data-free={available ? (check?.withinHours ? "usual" : "outside") : "busy"}
                      aria-pressed={selected}
                      aria-disabled={!selected && (!available || full)}
                      aria-label={(badge ? badge + " · " : "") + name}
                      aria-description={
                        full ? "Remove an option to choose a new time." : reason || undefined
                      }
                      title={[name, reason].filter(Boolean).join(" · ")}
                      onKeyDown={(e) => move(e, row, col)}
                      onFocus={() => setCursor(t)}
                      onClick={() => {
                        if (selected || (available && !full)) toggle(start);
                      }}
                    >
                      {selected ? (
                        <Check />
                      ) : (
                        badge || <span aria-hidden="true">{clock(t, zone, h24)}</span>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
