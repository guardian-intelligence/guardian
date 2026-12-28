import { useState } from "react";
import { Copy, CopyCheck, Plus, X, Pencil, Trash2 } from "lucide-react";
import type { Schedule } from "./model";
import { dayLabel, hm, minutes, monthAt, today, weekdays, weekStartIndex } from "./time";
import { WeeklyGrid } from "./WeeklyGrid";
import { rowError, type Range } from "./weeklyRanges";
import { ErrorLine, Modal, Month, Segments } from "./ui";

type Overrides = Schedule["overrides"];
const office = () => ({ startTime: "09:00", endTime: "17:00" });
const closed = { startTime: "00:00", endTime: "00:00" };
function nextRange(rows: Range[]) {
  if (!rows.length) return office();
  const last = Math.max(...rows.map((r) => minutes(r.endTime || "00:00")));
  const start = last <= 22 * 60 ? last + 60 : last;
  return start < 1440 ? { startTime: hm(start), endTime: hm(Math.min(1440, start + 60)) } : null;
}
function Ranges({
  rows,
  change,
  day,
}: {
  rows: Range[];
  change: (v: Range[]) => void;
  day: string;
}) {
  return (
    <div className="av-stack">
      {rows.length ? (
        rows.map((r, i) => {
          const patch = (diff: Partial<Range>) =>
            change(rows.map((old, j) => (i === j ? { ...old, ...diff } : old)));
          return (
            <div key={i} className="av-actions" role="group" aria-label={day + " hours " + (i + 1)}>
              <div className="av-hours">
                <input
                  type="time"
                  aria-label="Start time"
                  value={r.startTime}
                  onChange={(e) => patch({ startTime: e.target.value })}
                />
                –
                <input
                  type="time"
                  aria-label="End time"
                  value={r.endTime === "24:00" ? "00:00" : r.endTime}
                  onChange={(e) =>
                    patch({ endTime: e.target.value === "00:00" ? "24:00" : e.target.value })
                  }
                />
              </div>
              <button
                type="button"
                className="av-icon quiet"
                aria-label={"Remove hours on " + day}
                onClick={() => change(rows.filter((_, j) => i !== j))}
              >
                <X />
              </button>
              {r.endTime === "24:00" && <small>Ends at midnight</small>}
            </div>
          );
        })
      ) : (
        <small>Unavailable</small>
      )}
      <ErrorLine>{rowError(rows)}</ErrorLine>
    </div>
  );
}
function CopyDays({
  source,
  chosen,
  done,
  close,
}: {
  source: number;
  chosen: number[];
  done: (days: number[]) => void;
  close: () => void;
}) {
  const [targets, select] = useState(chosen.filter((i) => i !== source));
  const days = weekdays.map((_, i) => i).filter((i) => i !== source);
  return (
    <Modal title={"Copy " + weekdays[source] + " hours"} close={close}>
      <div className="av-stack">
        <p>Replace the working hours on these days.</p>
        <div className="av-actions">
          <button onClick={() => select(days)}>Every day</button>
          <button onClick={() => select(days.filter((i) => i > 0 && i < 6))}>Weekdays</button>
          <button className="quiet" onClick={() => select([])}>
            Clear
          </button>
        </div>
        {days.map((i) => (
          <label key={i} className="av-check">
            <input
              type="checkbox"
              checked={targets.includes(i)}
              onChange={(e) =>
                select(e.target.checked ? [...targets, i] : targets.filter((j) => j !== i))
              }
            />
            {weekdays[i]}
          </label>
        ))}
        <div className="av-actions end">
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!targets.length} onClick={() => done(targets)}>
            <CopyCheck />
            Apply hours
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function WeeklyHours({
  days,
  update: save,
  firstDay,
}: {
  days: Range[][];
  update: (days: Range[][]) => void;
  firstDay: string;
}) {
  const [copy, setCopy] = useState<number>();
  const [mode, view] = useState<"List" | "Week">("List");
  const [undo, rememberChange] = useState<Range[][][]>([]);
  const issue = days.map(rowError).find(Boolean);
  function update(next: Range[][]) {
    if (!issue) rememberChange((old) => [...old.slice(-19), days]);
    save(next);
  }
  const [backup, remember] = useState<Range[][]>(days);
  const active = days.flatMap((d, i) => (d.length ? [i] : []));
  const order = weekdays.map((_, i) => (i + weekStartIndex(firstDay)) % 7);
  const reset = () => {
    if (active.length) {
      remember(days);
      update(weekdays.map(() => []));
    } else
      update(
        backup.some((d) => d.length)
          ? backup
          : weekdays.map((_, i) => (i > 0 && i < 6 ? [office()] : [])),
      );
  };
  return (
    <>
      <div className="av-row av-wrap">
        <h2>Weekly hours</h2>
        <div className="av-actions">
          {!!undo.length && (
            <button
              className="quiet"
              onClick={() => {
                save(undo.at(-1)!);
                rememberChange(undo.slice(0, -1));
              }}
            >
              Undo
            </button>
          )}
          <button onClick={reset}>
            {active.length ? "Use dates only" : "Restore weekly hours"}
          </button>
          <Segments
            label="Weekly hours view"
            value={mode}
            choose={view}
            values={[
              ["List", "List"],
              ["Week", "Week"],
            ]}
          />
        </div>
      </div>
      {mode === "Week" && issue && (
        <p role="alert">Correct the hours below to switch to the calendar.</p>
      )}
      {mode === "Week" && !issue ? (
        <WeeklyGrid days={days} order={order} update={update} copy={setCopy} />
      ) : (
        <div className="av-surface av-rows">
          {order.map((i) => {
            const day = weekdays[i]!;
            const rows = days[i]!;
            const add = nextRange(rows);
            function change(r: Range[]) {
              update(days.map((old, j) => (j === i ? r : old)));
            }
            return (
              <div className="av-item av-weekday" key={day}>
                <label className="av-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={!!rows.length}
                    onChange={(e) => {
                      if (!e.target.checked) remember(backup.map((r, j) => (i === j ? rows : r)));
                      change(e.target.checked ? (backup[i]?.length ? backup[i]! : [office()]) : []);
                    }}
                  />
                  {day}
                </label>
                <Ranges day={day} rows={rows} change={change} />
                <div className="av-actions">
                  <button
                    className="av-icon quiet"
                    title={"Add hours on " + day}
                    aria-label={"Add hours on " + day}
                    disabled={!add || rows.length >= 10}
                    onClick={() => add && change([...rows, add])}
                  >
                    <Plus />
                  </button>
                  <button
                    className="av-icon quiet"
                    title={"Copy " + day + " hours"}
                    aria-label={"Copy " + day + " hours"}
                    disabled={!rows.length || !!rowError(rows)}
                    onClick={() => setCopy(i)}
                  >
                    <Copy />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {copy !== undefined && (
        <CopyDays
          source={copy}
          chosen={active}
          close={() => setCopy(undefined)}
          done={(targets) => {
            update(days.map((old, j) => (targets.includes(j) ? days[copy]! : old)));
            setCopy(undefined);
          }}
        />
      )}
    </>
  );
}

type DateProps = {
  rows: Overrides;
  zone: string;
  weekStart: string;
  update: (o: Overrides) => void;
};
function DateEditor({
  rows,
  zone,
  weekStart,
  update,
  edit,
  close,
}: DateProps & { edit: string; close: () => void }) {
  const current = today(zone);
  const [dates, choose] = useState<string[]>(edit ? [edit] : []);
  const [month, move] = useState(monthAt(edit || current));
  const existing = rows.filter((r) => r.date === edit);
  const initiallyOff = existing.some((r) => r.startTime === r.endTime);
  const [off, unavailable] = useState(initiallyOff);
  const [periods, setPeriods] = useState<Range[]>(
    existing.length && !initiallyOff
      ? existing.map(({ startTime, endTime }) => ({ startTime, endTime }))
      : [office()],
  );
  const other = rows.filter((r) => r.date !== edit);
  const disabled = new Set(other.map((r) => r.date));
  const add = nextRange(periods);
  const tooMany = other.length + dates.length * (off ? 1 : periods.length) > 366;
  const valid = dates.length && !tooMany && (off || (periods.length > 0 && !rowError(periods)));
  function apply() {
    if (!valid) return;
    const next = dates.flatMap((date) =>
      (off ? [closed] : periods).map((row) => ({ ...row, date })),
    );
    update(
      [...other, ...next].sort(
        (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime),
      ),
    );
    close();
  }
  return (
    <Modal title={edit ? "Edit override" : "Add an override"} close={close}>
      <div className="av-stack av-date-editor">
        <small>{zone.replaceAll("_", " ")} · Past dates and other overrides are unavailable.</small>
        <Month
          zone={zone}
          weekStart={weekStart}
          min={current}
          max="2099-12-31"
          month={month}
          date=""
          selected={(s) => dates.includes(s)}
          marked={(s) => disabled.has(s)}
          move={move}
          enabled={(s) => s >= current && !disabled.has(s) && s <= "2099-12-31"}
          pick={(s) =>
            choose(dates.includes(s) ? dates.filter((x) => x !== s) : [...dates, s].sort())
          }
        />
        <div aria-live="polite">
          {!dates.length ? (
            <p>Select a date to set hours. You can select several.</p>
          ) : (
            <div className="av-actions av-date-chips">
              {dates.map((d) => (
                <button
                  key={d}
                  aria-label={"Remove " + dayLabel(d) + ", " + d.slice(0, 4)}
                  onClick={() => choose(dates.filter((x) => x !== d))}
                >
                  {dayLabel(d)}
                  <X />
                </button>
              ))}
            </div>
          )}
        </div>
        {!!dates.length && (
          <>
            <label className="av-check">
              <input
                type="checkbox"
                checked={off}
                onChange={(e) => unavailable(e.target.checked)}
              />
              Unavailable
            </label>
            {!off && (
              <>
                <Ranges rows={periods} day="Selected dates" change={setPeriods} />
                <div className="av-actions">
                  <button disabled={!add} onClick={() => add && setPeriods([...periods, add])}>
                    <Plus />
                    Add hours
                  </button>
                </div>
              </>
            )}
          </>
        )}
        {tooMany && <ErrorLine>A schedule can contain up to 366 override periods.</ErrorLine>}
        <div className="av-actions end av-apply-dates">
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!valid} onClick={apply}>
            {edit
              ? "Update override"
              : dates.length > 1
                ? "Apply to " + dates.length + " dates"
                : "Apply override"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DateOverrides(props: DateProps) {
  const { rows, zone, update } = props;
  const [editing, edit] = useState<string>();
  const current = today(zone);
  const grouped = new Map<string, Range[]>();
  for (const r of rows) {
    const list = grouped.get(r.date) ?? [];
    list.push(r);
    grouped.set(r.date, list);
  }
  const days = [...grouped.keys()].sort(),
    future = days.filter((d) => d >= current),
    past = days.filter((d) => d < current).reverse();
  function list(dates: string[]) {
    return (
      <div className="av-surface av-rows">
        {dates.map((day) => (
          <div key={day} className="av-item av-specific-day">
            <strong>{dayLabel(day, "full")}</strong>
            <div>
              {grouped.get(day)!.map((t, i) => (
                <span key={i}>
                  {t.startTime === t.endTime
                    ? "Unavailable"
                    : t.startTime + " – " + (t.endTime === "24:00" ? "midnight" : t.endTime)}
                </span>
              ))}
            </div>
            <div className="av-actions">
              {day >= current && (
                <button
                  title="Edit override"
                  className="av-icon quiet"
                  aria-label={"Edit override on " + dayLabel(day, "full")}
                  onClick={() => edit(day)}
                >
                  <Pencil />
                </button>
              )}
              <button
                className="av-icon quiet"
                aria-label={"Remove override on " + dayLabel(day, "full")}
                onClick={() => update(rows.filter((r) => r.date !== day))}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="av-row av-overrides-title">
        <div>
          <h2>Date overrides</h2>
          <p>Replace weekly hours on selected dates. Past dates move to the archive.</p>
        </div>
        <button onClick={() => edit("")}>
          <Plus />
          Add override
        </button>
      </div>
      {!!future.length && list(future)}
      {!!past.length && (
        <details className="av-archive">
          <summary>Archived overrides ({past.length})</summary>
          {list(past)}
        </details>
      )}
      {editing !== undefined && (
        <DateEditor {...props} edit={editing} close={() => edit(undefined)} />
      )}
    </>
  );
}
