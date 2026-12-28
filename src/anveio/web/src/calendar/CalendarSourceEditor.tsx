import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { CalendarPlus, FileUp } from "lucide-react";
import { manage, useTask } from "./client";
import { rangeLabel } from "./time";
import { useCalendarFile } from "./useCalendarFile";
import type { CalendarInfo } from "./calendarModel";
import type { CalendarSourcesView } from "./model";
import { ErrorLine, Modal, Toggle, Zone } from "./ui";

type Props = {
  data: CalendarSourcesView;
  existing?: CalendarInfo | undefined;
  importing: boolean;
  close: () => void;
  done: () => void;
};
export function SourceEditor({ data, existing, importing, close, done }: Props) {
  const h24 = useOwner24HourTime();
  const [name, rename] = useState(existing?.name ?? "");
  const [zone, setZone] = useState(existing?.timeZone ?? data.profile.timeZone);
  const [schedule, setSchedule] = useState(existing?.scheduleId ?? "");
  const [selected, toggle] = useState(existing?.selected ?? true);
  const [file, select] = useState<File>();
  const reading = useCalendarFile(file, zone);
  const preview = reading.snapshot;
  const [allowEmpty, confirmClear] = useState(false);
  const needsApproval = !!existing?.count && !preview?.intervals.length && !allowEmpty;
  const task = useTask();
  function read(chosen: File | undefined) {
    select(chosen);
    confirmClear(false);
    task.setError("");
  }
  return (
    <Modal
      title={
        importing
          ? existing
            ? "Refresh calendar file"
            : "Import calendar file"
          : existing
            ? "Edit calendar"
            : "New calendar"
      }
      close={close}
    >
      <form
        className="av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (importing && (!preview || needsApproval)) return;
          void task.run(async () => {
            const config = { name, timeZone: zone, scheduleId: schedule || null, selected };
            if (importing)
              await manage(
                "calendars/ics-feed/save",
                { ...config, externalId: existing?.id, snapshot: preview, allowEmpty },
                "POST",
                existing?.version,
              );
            else
              await manage(
                existing ? "calendars/" + existing.id : "calendars",
                config,
                existing ? "PATCH" : "POST",
                existing?.version,
              );
            done();
          });
        }}
      >
        <label>
          Calendar name
          <input
            autoFocus
            required
            value={name}
            maxLength={100}
            placeholder="Work"
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <div className="av-stack">
          <strong>{importing ? "Time zone for dates without an offset" : "Time zone"}</strong>
          <Zone
            value={zone}
            locked={task.pending || (!!existing?.readOnly && !importing)}
            choose={(z) => {
              setZone(z);
              read(file);
            }}
          />
        </div>
        {importing && (
          <>
            <p>
              This browser reads the file and keeps only busy times. Refresh it with a new file
              whenever your schedule changes.
            </p>
            <label>
              iCalendar file
              <input
                type="file"
                accept=".ics,text/calendar"
                disabled={task.pending}
                onChange={(e) => read(e.target.files?.[0])}
              />
            </label>
            {reading.pending && <small role="status">Reading calendar…</small>}
            <ErrorLine>{reading.error}</ErrorLine>
            {preview && (
              <section className="av-stack av-subgroup" role="status" aria-label="File preview">
                <strong>
                  {preview.intervals.length} busy{" "}
                  {preview.intervals.length === 1 ? "interval" : "intervals"}
                </strong>
                {preview.intervals.slice(0, 4).map((x) => (
                  <small key={x.start}>{rangeLabel(x.start, x.end, zone, h24)}</small>
                ))}
                {preview.intervals.length > 4 && (
                  <small>And {preview.intervals.length - 4} more</small>
                )}
                {!!preview.ignored && (
                  <small>{preview.ignored} free, cancelled or empty entries skipped.</small>
                )}
                {preview.through && (
                  <small>
                    Repeats expanded through {preview.through}. When checking for conflicts, booking
                    stops at that date until you refresh the file.
                  </small>
                )}
                {!!existing?.count && !preview.intervals.length ? (
                  <Toggle
                    label="Clear all previously imported busy times"
                    checked={allowEmpty}
                    onChange={confirmClear}
                  />
                ) : (
                  existing && <p>This replaces the previously imported busy times.</p>
                )}
              </section>
            )}
          </>
        )}
        <label>
          Apply conflicts to
          <select value={schedule} onChange={(e) => setSchedule(e.target.value)}>
            <option value="">All schedules</option>
            {data.schedules.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <Toggle label="Check for conflicts" checked={selected} onChange={toggle} />
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" className="quiet" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={task.pending || !name.trim() || (importing && (!preview || needsApproval))}
          >
            {importing ? <FileUp /> : <CalendarPlus />}
            {importing
              ? existing
                ? "Replace busy times"
                : "Import busy times"
              : existing
                ? "Save changes"
                : "Create calendar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
