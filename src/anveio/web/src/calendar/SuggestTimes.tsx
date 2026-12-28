import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { api, RequestError, useTask } from "./client";
import { type Listing } from "./model";
import { clock, dateIn, dayAt, endOf, instants, iso, rangeLabel, today, validDay } from "./time";
import { Modal, ErrorLine } from "./ui";

export default function SuggestTimes({
  info,
  zone,
  h24,
  close,
}: {
  info: Listing;
  zone: string;
  h24: boolean;
  close: () => void;
}) {
  const task = useTask();
  const [sent, finish] = useState(false);
  const [changed, recheck] = useState(false);
  const first = info.options?.[0]?.start;
  const [date, chooseDate] = useState(first ? dateIn(first, zone) : dayAt(today(zone), 1));
  const [time, chooseTime] = useState("");
  const [starts, update] = useState<string[]>([]);
  const available = validDay(date) && time ? instants(date, time, zone) : [];
  const format = (t: string) => rangeLabel(t, endOf(t, info.lengthInMinutes), zone, h24, "compact");
  const caption = zone.replaceAll("_", " ");
  const full = starts.length >= 3;
  const add = (t: number) => {
    if (t <= Date.now() || t > Date.now() + 366 * 86400000)
      return task.setError("Choose a future time within the next 366 days.");
    const value = iso(t);
    if (starts.includes(value)) return task.setError("This time is already in your list.");
    if (info.options?.some((o) => o.start === value))
      return task.setError("This time is already offered. Choose another time.");
    if (full) return;
    update([...starts, value].sort());
    chooseTime("");
    task.setError("");
  };
  const ready = !!starts.length && !time && !task.pending && !changed;
  return (
    <Modal
      title={sent ? "Suggestions saved" : "Suggest other times"}
      close={() => {
        if (!task.pending) close();
      }}
    >
      {sent ? (
        <div className="av-stack">
          <p role="status">
            The organizer can review your suggestions in Anveio. Your suggestions don’t reserve a
            time.
          </p>
          <div className="av-subgroup av-stack">
            {starts.map((t) => (
              <strong key={t}>{format(t)}</strong>
            ))}
          </div>
          <small>Check this same link for new options. No email will be sent.</small>
          <button className="primary" type="button" onClick={close}>
            <Check />
            Done
          </button>
        </div>
      ) : (
        <div className="av-stack av-alt-times" inert={task.pending}>
          <p>
            Suggest up to three times for this {info.lengthInMinutes}-minute meeting. The organizer
            will see your times and time zone. This won’t book a meeting.
          </p>
          <strong>{caption}</strong>
          {!full && (
            <>
              <div className="av-dates">
                <label>
                  Suggested date
                  <input
                    type="date"
                    value={date}
                    min={today(zone)}
                    max={dayAt(today(zone), 366)}
                    onChange={(e) => {
                      chooseDate(e.target.value);
                      task.setError("");
                    }}
                  />
                </label>
                <label>
                  Suggested time
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => {
                      chooseTime(e.target.value);
                      task.setError("");
                    }}
                  />
                </label>
              </div>
              {time && validDay(date) && !available.length && (
                <small role="alert">This local time doesn’t exist. Choose another time.</small>
              )}
              {available.length > 1 && (
                <small>This time occurs twice. Choose which one to add.</small>
              )}
              <div className="av-actions av-wrap">
                {available.length > 1 ? (
                  available.map((t) => (
                    <button key={t} type="button" onClick={() => add(t)}>
                      <Plus />
                      Add {clock(t, zone, h24, true)}
                    </button>
                  ))
                ) : (
                  <button
                    type="button"
                    onClick={() => add(available[0]!)}
                    disabled={!available.length}
                  >
                    <Plus />
                    Add time
                  </button>
                )}
                {time && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      chooseTime("");
                      task.setError("");
                    }}
                  >
                    Clear time
                  </button>
                )}
              </div>
            </>
          )}
          {!!starts.length && (
            <div className="av-stack av-subgroup" aria-live="polite">
              {starts.map((t) => (
                <div className="av-row" key={t}>
                  <strong>{format(t)}</strong>
                  <button
                    type="button"
                    aria-label={"Remove " + format(t)}
                    className="av-icon quiet"
                    onClick={() => {
                      update(starts.filter((other) => other !== t));
                      task.setError("");
                    }}
                  >
                    <X />
                  </button>
                </div>
              ))}
            </div>
          )}
          <ErrorLine>{task.error}</ErrorLine>
          {!!starts.length && time && <small>Add or clear the time above to continue.</small>}
          <div className="av-actions end">
            <button type="button" onClick={close}>
              {changed ? "Check invitation" : "Cancel"}
            </button>
            {!changed && (
              <button
                type="button"
                className="primary"
                disabled={!ready}
                onClick={() =>
                  void task.run(async () => {
                    try {
                      await api("i/" + info.id + "/alternatives", {
                        body: { timeZone: zone, starts },
                        version: info.version,
                      });
                      finish(true);
                    } catch (e) {
                      if (e instanceof RequestError && [404, 410, 412].includes(e.status))
                        recheck(true);
                      throw e;
                    }
                  })
                }
              >
                {task.pending ? "Saving…" : "Share suggestions"}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
