import { useState, useEffect, useRef } from "react";
import { DayTimes } from "./DayTimes";
import { api, useData, useTask } from "./client";
import type { Listing, Slot } from "./model";
import { restrictionLabels, type CheckResult, type Restriction } from "./restrictions";
import { clock, dayLabel, instants, iso, monthGrid, today, wall } from "./time";
import { ErrorLine, Loading, Month, TimeFormat } from "./ui";

export type HostSlot = Slot & { overrideReasons?: Restriction[] };
export const overrides = {
  allowConflicts: true,
  allowBookingOutOfBounds: true,
  skipBookingLimits: true,
};
const parameters = new URLSearchParams(
  Object.entries(overrides).map(([k, v]) => [k, String(v)]),
).toString();

type Picker = {
  info: Listing;
  duration: number;
  h24: boolean;
  format: (value: boolean) => void;
  expanded: boolean;
  month: string;
  move: (month: string) => void;
  date: string;
  pick: (day: string) => void;
  choose: (slot: HostSlot) => void;
};
function CustomTime({
  day,
  info,
  duration,
  h24,
  choose,
}: Pick<Picker, "info" | "duration" | "h24" | "choose"> & { day: string }) {
  const [time, set] = useState("");
  const task = useTask();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const starts = time ? instants(day, time, info.timeZone) : [];
  function check(start: number) {
    void task.run(async () => {
      const request = new AbortController();
      pending.current = request;
      const q = new URLSearchParams({
        start: iso(start),
        duration: String(duration),
        overrideHost: "owner",
      });
      const result = await api<CheckResult>(
        "event-types/" + info.id + "/troubleshoot?" + q + "&" + parameters,
        { owner: true, version: info.version, signal: request.signal },
      );
      if (request.signal.aborted) return;
      const host = result.hosts.find((h) => h.id === "owner");
      if (!result.available || !host?.available)
        throw new Error(
          host?.restrictions
            .filter((c) => !host.bypassed.includes(c))
            .map((c) => restrictionLabels[c])
            .join(". ") || "This time is unavailable.",
        );
      choose({ start: result.start, end: result.end, overrideReasons: host.bypassed });
    });
  }
  return (
    <div className="av-custom-time">
      <div className="av-row">
        <label>
          Custom time
          <input
            type="time"
            step={60}
            value={time}
            disabled={task.pending}
            onChange={(e) => {
              set(e.target.value);
              task.setError("");
            }}
          />
        </label>
        {starts.length < 2 && (
          <button disabled={!starts.length || task.pending} onClick={() => check(starts[0]!)}>
            Check
          </button>
        )}
      </div>
      {starts.length > 1 && (
        <>
          <p>This time occurs twice. Choose which one.</p>
          <div className="av-actions">
            {starts.map((t) => (
              <button key={t} disabled={task.pending} onClick={() => check(t)}>
                {clock(t, info.timeZone, h24, true)}
              </button>
            ))}
          </div>
        </>
      )}
      <ErrorLine>
        {time && !starts.length
          ? "This local time does not exist. Choose another time."
          : task.error}
      </ErrorLine>
    </div>
  );
}

export function HostTimes({
  info,
  duration,
  h24,
  format,
  expanded,
  month,
  move,
  date,
  pick,
  choose,
}: Picker) {
  const zone = info.timeZone;
  const current = today(zone);
  const { dates } = monthGrid(month, current, info.weekStart);
  const min = expanded ? current : info.firstDay;
  const max = expanded ? "2099-12-31" : info.lastDay;
  const query = new URLSearchParams({
    eventTypeId: info.id,
    duration: String(duration),
    timeZone: zone,
  });
  const days = useData<{ slots: string[] }>(
    expanded
      ? ""
      : "slots/with-host/owner?" +
          query +
          "&format=days&start=" +
          dates[0] +
          "&end=" +
          dates.at(-1),
    true,
  );
  const enabled = (d: string) =>
    d >= min && d <= max && (expanded || !!days.data?.slots.includes(d));
  const day = (dates.includes(date) && enabled(date) ? date : dates.find(enabled)) ?? "";
  const path = expanded
    ? "slots/host-overrides/owner?" + parameters + "&"
    : "slots/with-host/owner?";
  const times = useData<{ slots: Record<string, HostSlot[]> }>(
    day ? path + query + "&format=range&start=" + day + "&end=" + day : "",
    true,
  );
  const slots = times.data?.slots[day] ?? [];
  const problem = days.error || times.error;

  function button(slot: HostSlot) {
    const t = wall(slot.start, zone);
    const folded = instants(t.date, t.time, zone).length > 1;
    const reasons = slot.overrideReasons;
    const warning = reasons?.[0];
    const label = clock(slot.start, zone, h24, folded);
    return (
      <button key={slot.start} className="av-slot" onClick={() => choose(slot)}>
        <span>
          {expanded && <i aria-hidden="true" data-blocked={!!warning} />}
          {label}
        </span>
        {expanded && !warning && <span className="av-visually-hidden">Available</span>}
        {warning && (
          <small>
            {restrictionLabels[warning]}
            {reasons && reasons.length > 1 && (
              <>
                {" "}
                +{reasons.length - 1}
                <span className="av-visually-hidden">
                  {", " +
                    reasons
                      .slice(1)
                      .map((r) => restrictionLabels[r])
                      .join(", ")}
                </span>
              </>
            )}
          </small>
        )}
      </button>
    );
  }
  return (
    <>
      <Month
        date={day}
        month={month}
        move={move}
        pick={pick}
        enabled={enabled}
        min={min}
        max={max}
        weekStart={info.weekStart}
        zone={zone}
      />
      <section className="av-time-list">
        <div className="av-row">
          <h2 aria-live="polite">{day ? dayLabel(day) : "Times"}</h2>
          <TimeFormat h24={h24} set={format} />
        </div>
        {problem ? (
          <>
            <ErrorLine>{problem}</ErrorLine>
            <button
              onClick={() => {
                days.refresh();
                times.refresh();
              }}
            >
              Retry
            </button>
          </>
        ) : (!expanded && !days.data) || (day && !times.data) ? (
          <Loading />
        ) : slots.length ? (
          <DayTimes
            key={day + "@" + duration + "@" + expanded}
            slots={slots}
            zone={zone}
            h24={h24}
            render={button}
          />
        ) : (
          <p>
            {day
              ? "No times on this day. Choose another date."
              : "No open dates this month. Try another month or turn on Book any time."}
          </p>
        )}
        {expanded && day && (
          <CustomTime
            key={day + "@" + duration}
            day={day}
            info={info}
            duration={duration}
            h24={h24}
            choose={choose}
          />
        )}
      </section>
    </>
  );
}
