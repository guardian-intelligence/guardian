import { CalendarDays, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { labels, symbols } from "./away";
import { api, RequestError, manage, useData, useLiveChecks, useTask } from "./client";
import {
  absenceReasons,
  type Away,
  type AvailabilityView,
  type TimeOffReview,
  prefix,
} from "./model";
import { useOwner24HourTime } from "./ownerClock";
import { dayLabel, rangeLabel, validDay } from "./time";
import { ErrorLine, Modal, Toggle } from "./ui";

type Props = { data: AvailabilityView; refresh: () => void };
const path = "me/ooo";
function Summary({ zone, impact: { meetings, options } }: { zone: string; impact: TimeOffReview }) {
  const h24 = useOwner24HourTime();
  const range = (m: { start: string; end: string }) =>
    rangeLabel(m.start, m.end, zone, h24, "compact");
  if (!meetings.length && !options.length) return null;
  return (
    <section
      aria-label="Conflicts during time off"
      className="av-subgroup av-stack av-absence-hits"
    >
      {meetings.length > 0 && (
        <>
          <strong>
            {meetings.length === 1
              ? "One booking stays on your calendar"
              : meetings.length + " bookings stay on your calendar"}
          </strong>
          <small>Review these separately if you need to move or cancel them.</small>
          {meetings.map((b) => (
            <a
              href={prefix + "/bookings?uid=" + b.uid}
              key={b.uid}
              target="_blank"
              rel="noreferrer"
            >
              {b.title} · {b.name}
              <small>{range(b)}</small>
            </a>
          ))}
        </>
      )}
      {options.length > 0 && (
        <>
          <strong>
            {options.length === 1
              ? "One offered time will be blocked"
              : options.length + " offered times will be blocked"}
          </strong>
          {options.map((o) => (
            <a
              href={prefix + "/invitation/" + o.id}
              key={o.id + o.start}
              target="_blank"
              rel="noreferrer"
            >
              {o.title}
              <small>{range(o)}</small>
            </a>
          ))}
        </>
      )}
    </section>
  );
}

function TimeOffForm({ data, refresh, entry, close }: { entry?: Away; close: () => void } & Props) {
  const [start, setStart] = useState(entry?.start ?? "");
  const [end, setEnd] = useState(entry?.end ?? "");
  const [scheduleId, setSchedule] = useState(entry?.scheduleId ?? "");
  const [reason, setReason] = useState(entry?.reason ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [visible, share] = useState(!!entry?.notice);
  const [icon, setIcon] = useState(entry?.notice?.reason ?? "unspecified");
  const [publicText, setPublicText] = useState(entry?.notice?.note ?? "");
  const task = useTask();
  const dates = { start, end, scheduleId: scheduleId || null };
  const valid = validDay(start) && validDay(end) && start <= end;
  const check = useData<TimeOffReview>(
    valid ? { path: "workspace/time-off", body: dates } : "",
    true,
  );
  useLiveChecks(valid && !task.pending, check.refresh);
  // Never silently substitute a new list after the user has scrolled to Save.
  const key = JSON.stringify(dates);
  const [reviewed, acknowledge] = useState<{ key: string; revision: string }>();
  const revision = check.data?.revision;
  useEffect(() => {
    if (revision) acknowledge((prev) => (prev?.key === key ? prev : { key, revision }));
  }, [key, revision]);
  const changed = !!revision && reviewed?.key === key && revision !== reviewed.revision;
  const ready = valid && !!revision && reviewed?.key === key && !changed;
  return (
    <Modal
      title={entry ? "Edit time off" : "Add time off"}
      close={() => {
        if (!task.pending) {
          close();
          refresh();
        }
      }}
    >
      <form
        className="av-stack"
        inert={task.pending}
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          check.stop();
          void task.run(async () => {
            const body = {
              ...dates,
              reason,
              notes,
              notice: visible ? { reason: icon, note: publicText } : null,
            };
            try {
              await api(entry ? path + "/" + entry.id : path, {
                owner: true,
                body,
                method: entry ? "PATCH" : "POST",
                version: entry ? (entry.version ?? 1) : undefined,
                timeOffReview: revision,
              });
            } catch (error) {
              if (error instanceof RequestError && error.code === "review_changed") {
                check.invalidate();
                return;
              }
              throw error;
            }
            close();
            refresh();
          });
        }}
      >
        <div className="av-dates">
          <label>
            First day
            <input
              type="date"
              required
              value={start}
              max="2099-12-31"
              onChange={(e) => {
                setStart(e.target.value);
                if (e.target.value > end) setEnd(e.target.value);
              }}
            />
          </label>
          <label>
            Last day
            <input
              type="date"
              required
              value={end}
              min={start}
              max="2099-12-31"
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        <label>
          Applies to
          <select value={scheduleId} onChange={(e) => setSchedule(e.target.value)}>
            <option value="">All schedules</option>
            {data.schedules.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.timeZone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <small>
          Both days are included in each schedule’s time zone. Existing bookings stay on the
          calendar.
        </small>
        {valid &&
          (check.error ? (
            <div className="av-actions">
              <ErrorLine>{check.error}</ErrorLine>
              <button type="button" onClick={check.refresh}>
                Check again
              </button>
            </div>
          ) : check.data ? (
            <>
              <Summary zone={data.profile.timeZone} impact={check.data} />
              {changed && (
                <div className="av-stack">
                  <strong role="alert">
                    Your calendar changed. Review the updated list before saving.
                  </strong>
                  {!check.data.meetings.length && !check.data.options.length && (
                    <small>No bookings or offers are affected now.</small>
                  )}
                  <button
                    type="button"
                    onClick={() => acknowledge({ key, revision: check.data!.revision })}
                  >
                    I’ve reviewed the changes
                  </button>
                </div>
              )}
            </>
          ) : (
            <small role="status">Checking meetings and invitations…</small>
          ))}
        <label>
          Private reason
          <input
            placeholder="Time off"
            value={reason}
            maxLength={250}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <details className="av-absence-detail" open={!!entry?.notes || undefined}>
          <summary>Private notes</summary>
          <textarea
            aria-label="Private notes"
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </details>
        <Toggle
          label="Show on booking pages"
          checked={visible}
          onChange={share}
          hint="Share an icon and optional message on personal reusable links."
        />
        {visible && (
          <div className="av-stack av-subgroup">
            <label>
              Public reason
              <select value={icon} onChange={(e) => setIcon(e.target.value as typeof icon)}>
                {absenceReasons.map((r) => (
                  <option value={r} key={r}>
                    {symbols[r]} {labels[r]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Public message
              <input
                type="text"
                placeholder="Back on Monday"
                value={publicText}
                maxLength={280}
                onChange={(e) => setPublicText(e.target.value)}
              />
            </label>
            <small>
              Anyone with an affected booking page can see the dates, reason and message. Your
              private notes stay private.
            </small>
          </div>
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" onClick={close} disabled={task.pending}>
            Cancel
          </button>
          {changed && <small>Check the changes above.</small>}
          <button className="primary" disabled={task.pending || !ready}>
            {entry ? "Save time off" : "Add time off"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function OutOfOffice({ data, refresh }: Props) {
  const [entry, edit] = useState<Away | null | undefined>();
  const [remove, ask] = useState<Away>();
  const task = useTask();
  const rows = [...data.away].sort((a, b) => b.start.localeCompare(a.start));
  return (
    <section className="av-stack">
      <div className="av-row">
        <h2>Out of office</h2>
        <button className="primary" onClick={() => edit(null)}>
          <Plus />
          Add time off
        </button>
      </div>
      {!rows.length && (
        <div className="av-surface av-empty">
          <CalendarDays />
          <strong>No time off scheduled</strong>
          <small>Block full days. Add an optional public notice or keep the dates private.</small>
        </div>
      )}
      {rows.map((row) => (
        <div key={row.id} className="av-surface av-item">
          <div>
            <strong>{row.reason || "Out of office"}</strong>
            <div className="av-line">
              {dayLabel(row.start, "compact")}
              {row.start !== row.end && " – " + dayLabel(row.end, "compact")}
            </div>
            <small>
              {data.schedules.find((s) => s.id === row.scheduleId)?.name ?? "All schedules"} ·{" "}
              {row.notice ? symbols[row.notice.reason] + " Public notice" : "Private"}
            </small>
          </div>
          <div className="av-actions">
            <button
              className="av-icon"
              aria-label={"Edit time off, " + (row.reason || row.start)}
              onClick={() => edit(row)}
            >
              <Pencil />
            </button>
            <button
              className="av-icon"
              aria-label={"Remove time off, " + (row.reason || row.start)}
              onClick={() => {
                task.setError("");
                ask(row);
              }}
            >
              <Trash2 />
            </button>
          </div>
        </div>
      ))}
      {entry !== undefined && (
        <TimeOffForm
          data={data}
          refresh={refresh}
          {...(entry ? { entry } : {})}
          close={() => edit(undefined)}
        />
      )}
      {remove && (
        <Modal title="Remove time off?" close={() => ask(undefined)}>
          <div className="av-stack">
            <p>
              Your regular availability for {dayLabel(remove.start, "compact")} –{" "}
              {dayLabel(remove.end, "compact")} will apply again.
            </p>
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-actions end">
              <button onClick={() => ask(undefined)}>Cancel</button>
              <button
                className="danger"
                disabled={task.pending}
                onClick={() =>
                  task.run(async () => {
                    await manage(path + "/" + remove.id, {}, "DELETE", remove.version ?? 1);
                    ask(undefined);
                    refresh();
                  })
                }
              >
                Confirm removal
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
