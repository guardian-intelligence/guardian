import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Modal, ErrorLine, Zone, Toggle } from "./ui";
import { draftParams, type Spacing } from "./InvitePreview";
import { useData } from "./client";
import type { EventType } from "./model";
import type { SuggestedTimes } from "./restrictions";
import { clock, dateIn, dayAt, dayLabel, endOf, MINUTE, rangeLabel, today } from "./time";

type Props = {
  zone: string;
  compare: string;
  day: string;
  h24: boolean;
  duration: number;
  spacing: Spacing;
  existing?: EventType | undefined;
  chosen: string[];
  close: () => void;
  add: (starts: string[], comparison: string) => void;
};
export default function TimeFinder({
  zone,
  compare,
  day,
  h24,
  duration,
  spacing,
  existing,
  chosen,
  close,
  add,
}: Props) {
  const min = today(zone);
  const [from, setFrom] = useState(day < min ? min : day);
  const [days, span] = useState(14);
  const [step, grid] = useState(30);
  const [match, enable] = useState(Boolean(compare));
  const [guest, setGuest] = useState(compare || zone);
  const [start, begin] = useState("09:00");
  const [end, finish] = useState("17:00");
  const [weekdays, limit] = useState(true);
  const max = dayAt(min, 731 - days);
  const q = draftParams(duration, zone, spacing, existing);
  q.set("from", from);
  q.set("days", String(days));
  q.set("interval", String(step));
  for (const pick of chosen) q.append("selected", pick);
  if (match) {
    q.set("guestTimeZone", guest);
    q.set("guestStart", start);
    q.set("guestEnd", end);
    q.set("guestWeekdays", String(weekdays));
  }
  const problem =
    from < min || from > max
      ? "Choose a date range within the next two years."
      : match && (!start || !end || start >= end)
        ? "Choose guest hours that end later on the same day."
        : "";
  const path = problem ? "" : "invites/suggestions?" + q.toString();
  const { data, error, refresh } = useData<SuggestedTimes>(path, true);
  const [manual, setManual] = useState<{ result: SuggestedTimes; picks: string[] }>();
  const picks = manual && manual.result === data ? manual.picks : (data?.recommended ?? []);
  return (
    <Modal title="Find times" close={close}>
      <div className="av-stack av-finder">
        <p>
          {duration} minutes · {zone.replaceAll("_", " ")}
          <br />
          Fits your working hours and checks for conflicts.
        </p>
        <div className="av-finder-row">
          <label>
            From
            <input
              type="date"
              aria-label="Find from"
              min={min}
              max={max}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            Range
            <select value={days} onChange={(e) => span(+e.target.value)}>
              {[1, 7, 14, 28].map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? "One day" : v + " days"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Every
            <select value={step} onChange={(e) => grid(+e.target.value)}>
              {[15, 30, 60].map((v) => (
                <option key={v} value={v}>
                  {v} min
                </option>
              ))}
            </select>
          </label>
        </div>
        <Toggle label="Match guest hours" checked={match} onChange={enable} />
        {match && (
          <div className="av-stack av-finder-guest">
            <Zone value={guest} choose={setGuest} />
            <div className="av-finder-row">
              <label>
                Guest starts
                <input type="time" value={start} onChange={(e) => begin(e.target.value)} />
              </label>
              <label>
                Guest ends
                <input type="time" value={end} onChange={(e) => finish(e.target.value)} />
              </label>
            </div>
            <Toggle label="Monday to Friday only" checked={weekdays} onChange={limit} />
            <small>Uses the local hours you enter. Your guest’s calendar isn’t checked.</small>
          </div>
        )}
        {problem || error ? (
          <>
            <ErrorLine>{problem || error}</ErrorLine>
            {error && (
              <button type="button" onClick={refresh}>
                Try again
              </button>
            )}
          </>
        ) : !data ? (
          <p role="status">Checking your availability…</p>
        ) : (
          <Matches
            key={path}
            data={data}
            duration={duration}
            h24={h24}
            guest={match ? guest : ""}
            room={3 - chosen.length}
            chosen={picks}
            choose={(picks) => setManual({ result: data, picks })}
          />
        )}
      </div>
      {!!data?.starts.length && (
        <button
          className="primary large av-finder-add"
          type="button"
          disabled={!picks.length}
          onClick={() => add(picks, match ? guest : "")}
        >
          Add {picks.length === 1 ? "1 time" : picks.length + " times"}
        </button>
      )}
    </Modal>
  );
}

function Matches({
  data,
  duration,
  h24,
  guest,
  room,
  chosen,
  choose,
}: Pick<Props, "duration" | "h24"> & {
  chosen: string[];
  choose: (starts: string[]) => void;
  data: SuggestedTimes;
  guest: string;
  room: number;
}) {
  const { starts, recommended, timeZone: zone } = data;
  const preview = [...new Set([...recommended, ...chosen])].sort();
  const days = [...new Set(starts.map((t) => dateIn(t, zone)))];
  const [day, setDay] = useState(days[0]);
  const label = (t: string, z: string) => rangeLabel(t, endOf(t, duration), z, h24, "compact");
  const same = guest === zone;
  const cannotAdd = (t: string) =>
    !chosen.includes(t) &&
    (chosen.length >= room ||
      chosen.some((x) => Math.abs(Date.parse(x) - Date.parse(t)) < duration * MINUTE));
  function toggle(t: string) {
    choose(chosen.includes(t) ? chosen.filter((x) => x !== t) : [...chosen, t].sort());
  }
  return (
    <section className="av-stack av-matches" aria-label="Suggested times">
      {data.incomplete && (
        <p role="status">
          A calendar file ends before this search does. Some times may be missing.
        </p>
      )}
      {data.scheduleTimeZone !== zone && (
        <small>Working hours are set in {data.scheduleTimeZone.replaceAll("_", " ")}.</small>
      )}
      {!starts.length ? (
        <p role="status">No matches. Adjust the dates or hours, or pick a time manually.</p>
      ) : (
        <>
          <div className="av-row">
            <h3 aria-live="polite">
              {chosen.length} of {room} selected
            </h3>
            <button className="quiet" onClick={() => choose(chosen.length ? [] : recommended)}>
              {chosen.length ? "Clear" : "Use suggestions"}
            </button>
          </div>
          {preview.map((t) => (
            <button
              type="button"
              key={t}
              className="av-match"
              aria-pressed={chosen.includes(t)}
              disabled={cannotAdd(t)}
              onClick={() => toggle(t)}
            >
              <span>
                {label(t, zone)}
                {guest && !same && <small>Guest · {label(t, guest)}</small>}
              </span>
              {chosen.includes(t) && <Check />}
            </button>
          ))}
          {starts.length > recommended.length && (
            <details>
              <summary>
                Choose from all {starts.length} times <ChevronDown />
              </summary>
              <label>
                Available days
                <select value={day} onChange={(e) => setDay(e.target.value)}>
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {dayLabel(d, "full")}
                    </option>
                  ))}
                </select>
              </label>
              {chosen.length >= room && <small>Remove a selection to choose another time.</small>}
              <div className="av-finder-grid">
                {starts
                  .filter((t) => dateIn(t, zone) === day)
                  .map((t) => (
                    <button
                      type="button"
                      key={t}
                      aria-pressed={chosen.includes(t)}
                      disabled={cannotAdd(t)}
                      title={label(t, zone)}
                      onClick={() => toggle(t)}
                    >
                      {clock(t, zone, h24, true)}
                      {guest && !same && (
                        <small>
                          {dayLabel(dateIn(t, guest), "compact")} · {clock(t, guest, h24, true)}
                        </small>
                      )}
                    </button>
                  ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
