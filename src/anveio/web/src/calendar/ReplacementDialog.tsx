import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { CalendarDays, Plus, X } from "lucide-react";
import { api, ambiguousSave, manage, useTask } from "./client";
import { explanation, useInvitePreview } from "./InvitePreview";
import { canRequestChange, type Booking, type EventType } from "./model";
import {
  clock,
  dayAt,
  endOf,
  instants,
  iso,
  MINUTE,
  rangeLabel,
  today,
  validDay,
  wall,
} from "./time";
import { ErrorLine, Modal } from "./ui";

export function ReplacementDialog({
  original,
  current,
  event,
  zone,
  close,
  refresh,
}: {
  original: Booking;
  current: Booking;
  event: EventType;
  zone: string;
  close: () => void;
  refresh: () => void;
}) {
  const h24 = useOwner24HourTime();
  const task = useTask();
  const guestZone = original.attendee.timeZone;
  const [reason, setReason] = useState("");
  const [options, choose] = useState(() =>
    (original.replacementOptions ?? event.options ?? []).filter(
      (t) =>
        t !== original.start && Date.parse(t) > Date.now() + event.minimumBookingNotice * MINUTE,
    ),
  );
  const [adding, edit] = useState(!options.length);
  const [date, onDate] = useState(() => dayAt(wall(original.start, zone).date, 1));
  const [time, onTime] = useState(() => wall(original.start, zone).time);
  const changed =
    original.version !== current.version || !canRequestChange(current, event, Date.now());
  const pending = task.pending || changed;
  const possible =
    adding && validDay(date) && date >= today(zone) && time ? instants(date, time, zone) : [];
  const {
    index,
    checking,
    error,
    refresh: retry,
  } = useInvitePreview({
    enabled: !changed,
    duration: original.lengthInMinutes,
    zone,
    grid: [],
    chosen: options,
    extra: possible,
    existing: event,
    bookingUid: original.uid,
    spacing: event,
  });
  const caption = (t: string) =>
    t === original.start
      ? "This is the original time."
      : options.includes(t)
        ? "Already selected"
        : explanation(index.get(t));
  function canAdd(t: string) {
    return !pending && t !== original.start && !options.includes(t) && !!index.get(t)?.available;
  }
  function add(t: string) {
    if (!canAdd(t) || options.length >= 3) return;
    choose([...options, t].sort());
    onDate(dayAt(date, 1));
    edit(false);
    task.setError("");
  }
  const ready =
    options.length > 0 &&
    options.every((t) => index.get(t)?.available) &&
    !adding &&
    !pending &&
    !error;
  const path = "bookings/" + original.uid;
  async function save() {
    if (!ready) return;
    try {
      await manage(
        path + "/request-reschedule",
        { options, rescheduleReason: reason },
        "POST",
        original.version,
      );
    } catch (err) {
      // A response can be lost after commit. Never release twice or retry a
      // later revision. Read the organizer record and show its current state.
      if (!ambiguousSave(err)) {
        refresh();
        throw err;
      }
      const row = await api<Booking>(path, { owner: true }).catch(() => null);
      if (!row)
        throw new Error("Couldn’t verify the change. Check this booking before trying again.");
      if (row.version === original.version) throw err;
    }
    refresh();
    close();
  }
  const back = () => {
    if (!task.pending) close();
  };
  return (
    <Modal title="Request reschedule" close={back}>
      <div className="av-stack av-replacements">
        <div>
          <strong>
            {original.title} · {original.attendee.name}
          </strong>
          <p className="av-line">
            <CalendarDays />
            {rangeLabel(original.start, original.end, zone, h24)}
          </p>
        </div>
        <div className="av-stack av-subgroup">
          <div>
            <strong>Offer up to three new times</strong>
            <p>
              {original.lengthInMinutes} min · {zone}
            </p>
          </div>
          {options.map((t, i) => {
            const end = endOf(t, original.lengthInMinutes);
            const check = index.get(t);
            return (
              <div key={t} className="av-row av-replacement">
                <div>
                  <strong>{rangeLabel(t, end, zone, h24)}</strong>
                  {zone !== guestZone && (
                    <small>
                      For {original.attendee.name} · {rangeLabel(t, end, guestZone, h24)}
                    </small>
                  )}
                  {check && explanation(check) && (
                    <small className={check.available ? "" : "av-error"}>
                      {explanation(check)}
                    </small>
                  )}
                </div>
                <button
                  className="av-icon quiet"
                  type="button"
                  disabled={pending}
                  aria-label={"Remove option " + (i + 1)}
                  onClick={() => {
                    choose(options.filter((o) => o !== t));
                    if (options.length === 1) edit(true);
                    task.setError("");
                  }}
                >
                  <X />
                </button>
              </div>
            );
          })}
          {adding ? (
            <div className="av-stack">
              <div className="av-row">
                <label>
                  New date
                  <input
                    type="date"
                    min={today(zone)}
                    max="2099-12-31"
                    disabled={pending}
                    value={date}
                    onChange={(e) => onDate(e.target.value)}
                  />
                </label>
                <label>
                  New start
                  <input
                    type="time"
                    disabled={pending}
                    value={time}
                    onChange={(e) => onTime(e.target.value)}
                  />
                </label>
              </div>
              <div aria-live="polite">
                {date && time && !possible.length && (
                  <small>
                    {date < today(zone)
                      ? "Choose today or later."
                      : "This local time doesn’t exist. Choose another time."}
                  </small>
                )}
                {possible.length > 1 && (
                  <small>That hour happens twice. Choose the offset you want.</small>
                )}
                {possible.length === 1 && caption(iso(possible[0]!)) && (
                  <small>{caption(iso(possible[0]!))}</small>
                )}
              </div>
              <div className="av-actions">
                {possible.map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={!canAdd(iso(t))}
                    onClick={() => add(iso(t))}
                  >
                    <Plus />
                    {possible.length > 1 ? "Add " + clock(t, zone, h24, true) : "Add time"}
                  </button>
                ))}
                {!!options.length && (
                  <button type="button" disabled={pending} onClick={() => edit(false)}>
                    Discard time
                  </button>
                )}
              </div>
            </div>
          ) : (
            options.length < 3 && (
              <button type="button" disabled={pending} onClick={() => edit(true)}>
                <Plus />
                Add a time
              </button>
            )
          )}
          {!!error && (
            <div>
              <ErrorLine>{error}</ErrorLine>
              <button onClick={retry}>Check again</button>
            </div>
          )}
          <small role="status">
            {checking
              ? "Checking availability…"
              : event.holdOptions
                ? "Anveio will hold these times on your other links."
                : "These times will stay available on your other links."}
          </small>
        </div>
        <label>
          Message for the attendee
          <textarea
            disabled={pending}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <p>
          This cancels the original time now. {original.attendee.name} can choose a time for up to
          30 days or until these options expire. You’ll get a private message to copy. No email will
          be sent.
        </p>
        <ErrorLine>
          {changed ? "This booking changed. Go back to review it." : task.error}
        </ErrorLine>
        <div className="av-actions end">
          <button type="button" disabled={task.pending} onClick={back}>
            Back
          </button>
          <button type="button" className="danger" disabled={!ready} onClick={() => task.run(save)}>
            Release time and prepare request
          </button>
        </div>
      </div>
    </Modal>
  );
}
