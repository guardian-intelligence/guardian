import { CalendarSearch, X } from "lucide-react";
import { useEffect, useState } from "react";
import { type Interval } from "./calendarModel";
import { type LocalCheck, localCheck, localFlag } from "./localComparison";
import { dayLabel, deviceZone } from "./time";
import { ErrorLine, Modal, Zone } from "./ui";
import { useCalendarFile } from "./useCalendarFile";

function CompareFile({
  close,
  accept,
}: {
  close: () => void;
  accept: (check: LocalCheck) => void;
}) {
  const [file, select] = useState<File>();
  const [zone, changeZone] = useState(deviceZone);
  const { snapshot, pending, error } = useCalendarFile(file, zone);
  return (
    <Modal title="Check my calendar" close={close}>
      <div className="av-stack">
        <p>
          Choose an iCalendar export to mark busy times. Your browser reads it on this device. The
          organizer won’t see your file or conflicts.
        </p>
        <label>
          Calendar file (.ics)
          <input
            type="file"
            accept=".ics,text/calendar"
            onChange={(e) => select(e.target.files?.[0])}
          />
        </label>
        <div className="av-file-zone">
          <strong>Time zone for dates without an offset</strong>
          <Zone value={zone} choose={changeZone} />
        </div>
        <ErrorLine>{error}</ErrorLine>
        {pending && <small role="status">Reading calendar…</small>}
        {snapshot && (
          <section className="av-subgroup av-stack" role="status" aria-label="Calendar check">
            <strong>
              {snapshot.intervals.length === 0
                ? "No busy times found"
                : snapshot.intervals.length === 1
                  ? "One busy interval"
                  : snapshot.intervals.length + " busy intervals"}
            </strong>
            {snapshot.through && (
              <small>
                Repeats checked through {dayLabel(snapshot.through, "compact")}. Later times may be
                incomplete.
              </small>
            )}
          </section>
        )}
        <small>
          Only busy intervals from this export are compared. Changes made since the export won’t
          appear. Reloading clears the comparison.
        </small>
        <div className="av-actions end">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            type="button"
            disabled={!snapshot}
            onClick={() => {
              if (snapshot) accept(localCheck(snapshot, zone));
            }}
          >
            Compare times
          </button>
        </div>
      </div>
    </Modal>
  );
}

// Keep the file picker inside the dialog. The booker receives only intervals
// in memory. Never include them in bookings, browser tools or frame messages.
export function useGuestCalendar() {
  const [check, set] = useState<LocalCheck>();
  const [open, show] = useState(false);
  useEffect(() => {
    if (!check && !open) return;
    function clear() {
      show(false);
      set(undefined);
    }
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, [check, open]);
  return { check, set, open, show };
}

export function GuestCalendar({
  state,
  choices,
}: {
  state: ReturnType<typeof useGuestCalendar>;
  choices: Interval[];
}) {
  const { check, set, open, show } = state;
  if (typeof window === "undefined" || window.parent !== window) return null;
  const flags = choices.map((t) => localFlag(check, t));
  const conflicts = flags.filter((f) => f === "busy").length;
  const limited = flags.some((f) => f === "limited");
  return (
    <div className="av-local-check">
      <div className="av-actions">
        <button type="button" className="quiet" aria-haspopup="dialog" onClick={() => show(true)}>
          <CalendarSearch />
          {check ? "Calendar compared" : "Check my calendar"}
        </button>
        {check && (
          <button
            className="av-icon quiet"
            type="button"
            aria-label="Clear calendar comparison"
            onClick={() => set(undefined)}
          >
            <X />
          </button>
        )}
      </div>
      {check && (
        <div role="status">
          {conflicts > 0 && (
            <strong>
              {choices.length === 1
                ? "This time overlaps your calendar file."
                : conflicts +
                  (conflicts === 1 ? " time overlaps" : " times overlap") +
                  " your calendar file."}
            </strong>
          )}
          {limited && <strong>A selected time is beyond the repeat range in your file.</strong>}
          <small>Busy times in your file are marked. You can still choose them.</small>
          {check.through && (
            <small>Repeats checked through {dayLabel(check.through, "compact")}.</small>
          )}
        </div>
      )}
      {open && (
        <CompareFile
          close={() => show(false)}
          accept={(next) => {
            set(next);
            show(false);
          }}
        />
      )}
    </div>
  );
}
