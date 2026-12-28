import { Copy, Pencil, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { clock, minutes, MINUTE, weekdays } from "./time";
import { useOwner24HourTime } from "./ownerClock";
import { ErrorLine, Modal } from "./ui";
import { gridPoint, useGridDrag } from "./useGridDrag";
import {
  plotRange,
  suggestRange,
  withRange,
  type Draft,
  type Range,
  type Source,
} from "./weeklyRanges";

type Props = {
  days: Range[][];
  order: number[];
  update: (v: Range[][]) => void;
  copy: (day: number) => void;
};
const rows = 1440,
  height = 1300;
const pct = (n: number) => (100 * n) / rows + "%";

function PreciseHours({
  days,
  order,
  initial,
  save,
  close,
}: {
  days: Range[][];
  order: number[];
  initial: Draft;
  save: (v: Range[][]) => void;
  close: () => void;
}) {
  const [draft, change] = useState(initial);
  const { range, from } = draft;
  const { error, days: updated } = withRange(days, draft);
  function apply(v: Range[][]) {
    save(v);
    close();
  }
  return (
    <Modal title={from ? "Edit hours" : "Add hours"} close={close}>
      <form
        className="av-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!error) apply(updated);
        }}
      >
        <label>
          Day of week
          <select value={draft.day} onChange={(e) => change({ ...draft, day: +e.target.value })}>
            {order.map((i) => (
              <option value={i} key={i}>
                {weekdays[i]}
              </option>
            ))}
          </select>
        </label>
        <div className="av-row">
          <label>
            Start time
            <input
              required
              type="time"
              value={range.startTime}
              onChange={(e) => change({ ...draft, range: { ...range, startTime: e.target.value } })}
            />
          </label>
          <label>
            End time
            <input
              required
              type="time"
              value={range.endTime === "24:00" ? "00:00" : range.endTime}
              onChange={(e) =>
                change({
                  ...draft,
                  range: {
                    ...range,
                    endTime: e.target.value === "00:00" ? "24:00" : e.target.value,
                  },
                })
              }
            />
          </label>
        </div>
        {range.endTime === "24:00" && <small>Ends at midnight</small>}
        <ErrorLine>{error}</ErrorLine>
        <div className="av-actions end">
          {from && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                apply(
                  days.map((v, i) => (i === from.day ? v.filter((_, j) => j !== from.index) : v)),
                )
              }
            >
              Remove hours
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" disabled={!!error} className="primary">
            Apply hours
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function WeeklyGrid({ days, order, update, copy }: Props) {
  const h24 = useOwner24HourTime();
  const format = (n: number) =>
    n === 1440 ? (h24 ? "24:00" : "midnight") : clock(n * MINUTE, "UTC", h24);
  const times = (r: Range) => format(minutes(r.startTime)) + " – " + format(minutes(r.endTime));
  const [editing, edit] = useState<Draft>();
  const [drawing, setDrawing] = useState(false);
  const [notice, tell] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const first = useRef(
    days.some((d) => d.length) ? Math.min(...days.flat().map((r) => minutes(r.startTime))) : 540,
  );
  useLayoutEffect(() => {
    if (container.current)
      container.current.scrollTop = (Math.max(0, first.current - 35) * height) / rows;
  }, []);
  const drag = useGridDrag<Source, Draft | undefined>(
    container,
    (source, box, p) => {
      const point = gridPoint(box, p, rows);
      return point && plotRange(source, order[point.index]!, point.row);
    },
    (_, draft) => {
      if (!draft) {
        tell("Hours unchanged. Drop on a weekday.");
        return;
      }
      const result = withRange(days, draft);
      if (result.error) {
        tell(result.error);
        return;
      }
      update(result.days);
      tell(weekdays[draft.day] + " · " + times(draft.range) + ".");
    },
  );
  function start(e: PointerEvent<HTMLElement>, day: number, index?: number) {
    if (e.pointerType !== "mouse" && !drawing) return;
    const p =
      container.current && gridPoint(container.current, { x: e.clientX, y: e.clientY }, rows);
    if (!p) return;
    tell("");
    if (index === undefined) {
      drag.start(e, { kind: "add", day, anchor: p.row });
      return;
    }
    const edge = (e.target as Element).closest("[data-resize]")?.getAttribute("data-resize");
    drag.start(e, {
      kind: edge === "start" || edge === "end" ? edge : "move",
      day,
      index,
      range: days[day]![index]!,
      anchor: p.row,
    });
  }
  function add(day: number, row?: number) {
    edit({ day, range: suggestRange(days[day]!, row) });
  }
  const preview = drag.preview?.result;
  const error = preview ? withRange(days, preview).error : "";
  const label = preview
    ? weekdays[preview.day] + " · " + times(preview.range) + (error ? " · " + error : "")
    : notice;
  const style = (r: Range) => ({
    top: pct(minutes(r.startTime)),
    height: pct(minutes(r.endTime) - minutes(r.startTime)),
  });
  const ticks = Array.from({ length: 24 }, (_, i) => i * 60);
  return (
    <>
      <div className="av-actions av-plot-tools">
        <small>
          Drag to add or move hours. Drag an edge to resize. Select a block to edit exact times.
        </small>
        <button
          className="av-touch-edit"
          aria-pressed={drawing}
          onClick={() => setDrawing(!drawing)}
        >
          <Pencil />
          {drawing ? "Finish drawing" : "Draw by touch"}
        </button>
      </div>
      <div
        {...drag.handlers}
        ref={container}
        className="av-surface av-calendar-scroll av-hours-canvas"
        role="region"
        tabIndex={0}
        aria-label="Weekly availability"
        data-drawing={drawing || undefined}
      >
        <div className="av-calendar-times">
          <div className="av-calendar-corner" data-grid-corner />
          {order.map((day) => (
            <div className="av-day-header" key={day}>
              <strong>{weekdays[day]!.slice(0, 3)}</strong>
              <div>
                <button
                  className="av-icon quiet"
                  aria-label={"Add hours on " + weekdays[day]}
                  onClick={() => add(day)}
                >
                  <Plus />
                </button>
                <button
                  className="av-icon quiet"
                  aria-label={"Copy " + weekdays[day] + " hours"}
                  disabled={!days[day]!.length}
                  onClick={() => copy(day)}
                >
                  <Copy />
                </button>
              </div>
            </div>
          ))}
          <div className="av-ruler" style={{ height }}>
            {ticks.map((t) => (
              <span key={t} style={{ top: pct(t) }}>
                {format(t).replace(":00am", "am").replace(":00pm", "pm")}
              </span>
            ))}
          </div>
          {order.map((day) => (
            <div
              className="av-book-column"
              key={day}
              data-grid-day={weekdays[day]}
              style={{ height }}
            >
              {ticks.map((t) => (
                <div key={t} className="av-book-hour" style={{ top: pct(t) }} />
              ))}
              <button
                className="av-draw"
                aria-label={"Choose " + weekdays[day] + " hours"}
                tabIndex={-1}
                onPointerDown={(e) => start(e, day)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  add(day, e.detail ? ((e.clientY - rect.top) * rows) / rect.height : undefined);
                }}
              />
              {days[day]!.map((r, i) => {
                const title = weekdays[day] + " · " + times(r);
                const size = minutes(r.endTime) - minutes(r.startTime);
                return (
                  <button
                    key={i}
                    className="av-hours-block"
                    style={style(r)}
                    aria-label={title}
                    title={title}
                    data-short={size < 55 || undefined}
                    data-lifting={
                      (preview?.from?.day === day && preview.from.index === i) || undefined
                    }
                    onPointerDown={(e) => start(e, day, i)}
                    onClick={() => edit({ day, range: r, from: { day, index: i } })}
                  >
                    {size >= 35 && <span data-resize="start" />}
                    <span>{times(r)}</span>
                    {size >= 35 && <span data-resize="end" />}
                  </button>
                );
              })}
              {preview?.day === day && (
                <div
                  className="av-drop-guide av-destination"
                  aria-hidden
                  style={style(preview.range)}
                  data-invalid={!!error || undefined}
                >
                  {times(preview.range)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <small role="status" className="av-hours-result">
        {label || "Changes apply when you save the schedule."}
      </small>
      {editing && (
        <PreciseHours
          initial={editing}
          days={days}
          order={order}
          close={() => edit(undefined)}
          save={(v) => {
            tell("Hours updated.");
            update(v);
          }}
        />
      )}
    </>
  );
}
