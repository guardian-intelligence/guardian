import { useState } from "react";
import { clock, instants, iso, validDay, wall } from "./time";
import { deadlineLabel } from "./deadline";
import { ErrorLine } from "./ui";
type Props = {
  value: string | null;
  choose: (value: string | null) => void;
  zone: string;
  now: number;
  limit: string | null;
  h24: boolean;
  privateLink?: boolean;
};
function localInput(at: string, zone: string) {
  const value = wall(at, zone);
  return value.date + "T" + value.time;
}
export function ExpiryPicker({ value, choose, zone, now, limit, h24, privateLink = false }: Props) {
  const [mode, setMode] = useState(value ? "custom" : "");
  const [draft, setDraft] = useState("");
  const shown = value ? localInput(value, zone) : draft;
  function candidates(local: string) {
    const date = local.slice(0, 10),
      time = local.slice(11, 16);
    return validDay(date) && /^\d\d:\d\d$/.test(time) ? instants(date, time, zone) : [];
  }
  const options = mode === "custom" ? candidates(shown) : [];
  return (
    <>
      <label>
        Link expires
        <select
          value={mode}
          onChange={(ev) => {
            const key = ev.target.value;
            setMode(key);
            setDraft("");
            if (key === "custom") choose(value || null);
            else choose(key ? iso(Date.now() + Number(key) * 86400000) : "");
          }}
        >
          <option value="">
            {privateLink ? "No additional deadline" : "When the last time passes"}
          </option>
          {(privateLink ? [1, 3, 7, 14, 30] : [1, 3, 7, 14]).map((n) => (
            <option key={n} value={String(n)}>
              In {n} {n === 1 ? "day" : "days"}
            </option>
          ))}
          <option value="custom">Custom date and time</option>
        </select>
      </label>
      {mode === "custom" && (
        <label>
          Accept until
          <input
            type="datetime-local"
            value={shown}
            onChange={(ev) => {
              const local = ev.target.value;
              setDraft(local);
              const choices = candidates(local);
              choose(choices.length === 1 ? iso(choices[0]!) : null);
            }}
          />
        </label>
      )}
      {options.length > 1 && (
        <label>
          Which occurrence?
          <select value={value ?? ""} onChange={(ev) => choose(ev.target.value || null)}>
            <option value="">Choose a time</option>
            {options.map((t) => (
              <option key={t} value={iso(t)}>
                {clock(t, zone, h24, true)}
              </option>
            ))}
          </select>
        </label>
      )}
      {mode === "custom" && shown && !options.length && (
        <ErrorLine>This time is missing in the selected time zone.</ErrorLine>
      )}
      {value && Date.parse(value) > now && limit && (
        <small>
          Closes {deadlineLabel(limit, zone, h24)}
          {limit < value &&
            (privateLink ? " due to the meeting’s own deadline" : " when no times remain")}
          .
        </small>
      )}
    </>
  );
}
