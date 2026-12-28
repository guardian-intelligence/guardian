import { localFlag, flagText, type LocalCheck } from "./localComparison";
import { useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { useData, useTask } from "./client";
import type { PublicHold, ReviewedMeeting, SeriesOptions } from "./model";
import { clock, dayAt, dayLabel, dateIn, offsetOf, clockRange, validDay } from "./time";
import { ErrorLine, Loading, Modal } from "./ui";
import { useRemaining } from "./useReservation";
type Change =
  | { recurrenceCount: number }
  | { occurrence: number; start: string | null }
  | Record<string, never>;
type ReviewProps = {
  comparison: LocalCheck | undefined;
  hold: PublicHold;
  max: number;
  zone: string;
  h24: boolean;
  adjust: (body: Change) => Promise<PublicHold | undefined>;
  next: () => void;
  renew: () => Promise<void>;
  back: () => Promise<void>;
};
export function CountSelect({
  count,
  max,
  choose,
  disabled = false,
}: {
  count: number;
  max: number;
  choose: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="av-meeting-count">
      Number of meetings
      <select value={count} disabled={disabled} onChange={(ev) => choose(+ev.target.value)}>
        {Array.from({ length: max }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </label>
  );
}
function Alternate({
  comparison,
  hold,
  meeting,
  h24,
  zone,
  back,
  save,
  disabled,
  message,
}: Pick<ReviewProps, "hold" | "zone" | "h24" | "comparison"> & {
  meeting: ReviewedMeeting;
  back: () => void;
  save: (t: string | null) => void;
  disabled: boolean;
  message: string;
}) {
  const host = hold.series!.timeZone;
  const [day, choose] = useState(meeting.start ? dateIn(meeting.start, host) : meeting.date);
  const q = new URLSearchParams({ occurrence: String(meeting.number), date: day });
  const options = useData<SeriesOptions>("slots/reservations/" + hold.uid + "/series?" + q);
  const days = Array.from({ length: 7 }, (_, n) => dayAt(meeting.date, n - 3)).filter(validDay);
  const same = zone === host;
  return (
    <Modal
      title={"Replace meeting " + meeting.number}
      close={() => {
        back();
      }}
    >
      <div className="av-stack">
        <p>
          {(same
            ? "Days and times in " + zone
            : "Days in " + host + " · Times in " + zone
          ).replaceAll("_", " ")}
        </p>
        <div className="av-replace-days" role="group" aria-label="Replacement days">
          {days.map((d) => (
            <button
              type="button"
              disabled={disabled}
              key={d}
              aria-pressed={day === d}
              title={dayLabel(d, "full")}
              onClick={() => choose(d)}
            >
              {dayLabel(d).split(",")[0]} <strong>{Number(d.slice(-2))}</strong>
              <span className="av-visually-hidden"> {dayLabel(d, "month")}</span>
            </button>
          ))}
        </div>
        <div className="av-row av-wrap">
          <strong>{dayLabel(day, "compact")}</strong>
          <button
            className="av-icon"
            type="button"
            aria-label="Refresh alternatives"
            onClick={options.refresh}
          >
            <RefreshCw />
          </button>
        </div>
        {options.error ? (
          <ErrorLine>{options.error}</ErrorLine>
        ) : !options.data ? (
          <Loading />
        ) : !options.data.times.length ? (
          <p role="status">No times available on this day. Choose another date.</p>
        ) : (
          <div className="av-replace-list" role="group" aria-label="Available replacements">
            {options.data.times.map((t) => {
              const date = dateIn(t.start, zone);
              const flag = localFlag(comparison, t);
              return (
                <button
                  key={t.start}
                  disabled={disabled}
                  type="button"
                  aria-pressed={meeting.start === t.start}
                  onClick={() => save(t.start)}
                >
                  {date !== day && <small>{dayLabel(date)}</small>}
                  {clock(t.start, zone, h24, true)}
                  {flag && <small className="av-file-flag">{flagText[flag]}</small>}
                </button>
              );
            })}
          </div>
        )}
        <ErrorLine>{message}</ErrorLine>
        <div className="av-actions end">
          {meeting.changed && (
            <button type="button" disabled={disabled} onClick={() => save(null)}>
              Restore original date
            </button>
          )}
          <button className="quiet" type="button" onClick={back}>
            Back to series
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function ReviewRepeats({
  comparison,
  hold,
  max,
  zone,
  h24,
  adjust,
  next,
  renew,
  back,
}: ReviewProps) {
  const { meetings, timeZone } = hold.series!;
  const { remaining, expired } = useRemaining(hold);
  const [position, set] = useState<number>();
  const task = useTask();
  const locked = task.pending || remaining === 0;
  const unresolved = meetings.filter((m) => !m.held).length;
  const delta = (t: string) => offsetOf(Date.parse(t), zone) - offsetOf(Date.parse(t), timeZone);
  const first = delta(hold.start);
  function revise(change: Change) {
    if (locked) return;
    void task.run(async () => {
      try {
        if (await adjust(change)) set(undefined);
      } catch (e) {
        if (e instanceof Error && "status" in e && e.status === 404) expired();
        throw e;
      }
    });
  }
  const meeting = position ? meetings[position - 1] : undefined;
  return (
    <section className="av-guest-form av-stack av-review-repeats">
      <div className="av-row av-wrap">
        <h2>Review your dates</h2>
        <button
          type="button"
          aria-label="Recheck all dates"
          disabled={locked}
          onClick={() => revise({})}
          className="av-icon"
        >
          <RefreshCw />
        </button>
      </div>
      <CountSelect
        count={meetings.length}
        max={max}
        disabled={locked}
        choose={(recurrenceCount) => revise({ recurrenceCount })}
      />
      <div role="status">
        {unresolved ? (
          <p>
            {unresolved} {unresolved === 1 ? "date needs" : "dates need"} another time. Replace{" "}
            {unresolved === 1 ? "it" : "them"} or choose fewer meetings.
          </p>
        ) : (
          <p>
            {meetings.length} {meetings.length === 1 ? "meeting" : "meetings"} ·{" "}
            {zone.replaceAll("_", " ")}
          </p>
        )}
      </div>
      <ol className="av-series-rows" aria-label="Meeting dates">
        {meetings.map((m) => {
          const shifted = !!m.start && delta(m.start) !== first;
          const flag = m.start && m.end && localFlag(comparison, { start: m.start, end: m.end });
          return (
            <li key={m.number} data-unavailable={!m.held || undefined}>
              <div>
                <strong>
                  {m.start
                    ? dayLabel(dateIn(m.start, zone), "compact")
                    : dayLabel(m.date, "compact")}
                </strong>
                <small>
                  {m.start && m.end
                    ? clockRange(m.start, m.end, zone, h24, "compact")
                    : m.time + " · " + timeZone.replaceAll("_", " ") + " · Clock change"}
                </small>
                <div className="av-actions">
                  {flag && (
                    <span className="av-badge av-file-flag">{flagText[flag]} in your file</span>
                  )}
                  {!m.held && <span className="av-badge">Unavailable</span>}
                  {m.changed && <span className="av-badge">Replaced</span>}
                  {shifted && <span className="av-badge">Time shift</span>}
                </div>
              </div>
              {m.number === 1 ? (
                <small>First</small>
              ) : (
                <button
                  disabled={locked}
                  className="quiet"
                  type="button"
                  aria-label={"Replace meeting " + m.number}
                  onClick={() => {
                    task.setError("");
                    set(m.number);
                  }}
                >
                  Replace
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {remaining === 0 ? (
        <div className="av-stack">
          <p role="alert">
            Your hold expired. Recheck the original dates and review any replacements.
          </p>
          <button type="button" disabled={task.pending} onClick={() => void task.run(renew)}>
            Check dates again
          </button>
        </div>
      ) : (
        remaining !== undefined && (
          <small role="timer">
            Available dates held for {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </small>
        )
      )}
      <ErrorLine>{!meeting && task.error}</ErrorLine>
      <div className="av-actions end">
        <button
          className="quiet"
          type="button"
          disabled={task.pending}
          onClick={() => void task.run(back)}
        >
          Back
        </button>
        <button type="button" className="primary" disabled={locked || !!unresolved} onClick={next}>
          <Check />
          Continue
        </button>
      </div>
      {meeting && (
        <Alternate
          comparison={comparison}
          hold={hold}
          h24={h24}
          zone={zone}
          meeting={meeting}
          disabled={locked}
          message={
            remaining === 0
              ? "This hold expired. Return to the series to check the dates again."
              : task.error
          }
          back={() => {
            task.setError("");
            set(undefined);
          }}
          save={(start) => revise({ occurrence: meeting.number, start })}
        />
      )}
    </section>
  );
}
