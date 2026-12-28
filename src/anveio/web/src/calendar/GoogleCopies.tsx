import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, useData, useLiveChecks, useTask } from "./client";
import type { CopyItem, CopyList, CopyAction, Interval } from "./calendarModel";
import { ErrorLine, Modal } from "./ui";
import { rangeLabel } from "./time";

const path = "calendars/google/copies";
const labels: Record<CopyAction, [string, string, string]> = {
  add: ["Copy time", "Copy to Google Calendar?", "Copy busy time"],
  move: ["Review move", "Move the Google Calendar copy?", "Move busy time"],
  remove: ["Review removal", "Remove the Google Calendar copy?", "Remove copy"],
  check: ["Check status", "Check Google Calendar?", "Check copy"],
  forget: ["Review change", "Forget the local record?", "Forget record"],
};
const notes: Record<CopyAction, string> = {
  add: "This creates a private event called “Busy” on your separate Google calendar. It includes the times only. Anyone with permission to view private events could see it.",
  move: "This moves the matching private “Busy” event on your separate Google calendar. A copy you edited in Google will be left alone.",
  remove:
    "The original time is no longer confirmed here. Remove the matching “Busy” event from your separate Google calendar. This keeps the Anveio booking history.",
  check:
    "Anveio couldn’t confirm the last change. This reads the event on your separate Google calendar without making changes.",
  forget:
    "Anveio couldn’t match the Google event. Check it in Google Calendar first. Forgetting leaves it there, so copying again could create a duplicate.",
};
const readOnly = {
  working: "In progress",
  copied: "Copied",
  differentCalendar: "Different destination",
};
function Times({ row, zone }: { row: CopyItem; zone: string }) {
  const h24 = useOwner24HourTime();
  const format = (r: Interval) => rangeLabel(r.start, r.end, zone, h24, "full");
  return (
    <>
      {row.saved && row.status !== "copied" && <small>Last copied · {format(row.saved)}</small>}
      {row.current && (
        <small>
          {row.saved && row.status !== "copied" && "Confirmed time · "}
          {format(row.current)}
        </small>
      )}
    </>
  );
}
type Selection = CopyItem & { status: CopyAction };
export function GoogleCopies({ zone }: { zone: string }) {
  const list = useData<CopyList>(path, true);
  const [limit, setLimit] = useState(8);
  const [selected, review] = useState<Selection>();
  const task = useTask();
  const [status, setStatus] = useState("");
  const rows = list.data?.items ?? [];
  useLiveChecks(
    !selected && !!list.data?.enabled,
    list.refresh,
    rows.some((x) => x.status === "working") ? 5000 : 30000,
  );
  if (list.data && !list.data.enabled) return null;
  function apply(row: Selection) {
    void task.run(async () => {
      try {
        await api(path + "/" + row.uid, {
          owner: true,
          method: "POST",
          body: { action: row.status },
          version: row.revision,
        });
        setStatus(
          {
            add: "Busy time copied.",
            move: "Copy moved.",
            remove: "Copy removed.",
            check: "Status checked. Review the list before making more changes.",
            forget: "Local record removed. The external event was left alone.",
          }[row.status],
        );
      } finally {
        review(undefined);
        list.refresh();
      }
    });
  }
  function close() {
    if (!task.pending) review(undefined);
  }
  return (
    <section className="av-fields av-surface" aria-label="Private calendar copies">
      <div className="av-row av-wrap">
        <h2>Private calendar copies</h2>
        <button
          className="av-icon"
          aria-label="Refresh calendar copies"
          disabled={task.pending}
          onClick={() => list.refresh()}
        >
          <RefreshCw />
        </button>
      </div>
      <p>
        Copy confirmed times to a separate Google calendar as “Busy”. You review each change. No
        guest details, reminders or invitations are included.
      </p>
      <small>Times in {zone.replaceAll("_", " ")} · Copies don’t update automatically.</small>
      <ErrorLine>{task.error || list.error}</ErrorLine>
      {status && <small role="status">{status}</small>}
      {!list.error &&
        (!list.data ? (
          <small>Loading copies…</small>
        ) : !rows.length ? (
          <small>No upcoming times to copy.</small>
        ) : null)}
      {rows.slice(0, limit).map((r) => {
        const { status } = r;
        return (
          <div className="av-stack" key={r.uid}>
            <hr />
            <div className="av-row av-wrap">
              <strong>{r.title}</strong>
              {status === "working" || status === "copied" || status === "differentCalendar" ? (
                <span className="av-badge">{readOnly[status]}</span>
              ) : (
                <button
                  disabled={task.pending}
                  onClick={() => {
                    task.setError("");
                    setStatus("");
                    review({ ...r, status });
                  }}
                >
                  {labels[status][0]}
                </button>
              )}
            </div>
            <Times row={r} zone={zone} />
            {status === "differentCalendar" && (
              <small>This copy belongs to a previously configured calendar. Review it there.</small>
            )}
            {status === "forget" && (
              <small>The external event could not be matched. Review it in Google Calendar.</small>
            )}
          </div>
        );
      })}
      {rows.length > limit && (
        <button onClick={() => setLimit((n) => n + 8)}>Show more times</button>
      )}
      {selected && (
        <Modal title={labels[selected.status][1]} close={close}>
          <div className="av-stack">
            <strong>{selected.title}</strong>
            <Times row={selected} zone={zone} />
            <p>{notes[selected.status]}</p>
            <div className="av-actions end">
              <button disabled={task.pending} onClick={close}>
                Cancel
              </button>
              <button
                disabled={task.pending}
                className={
                  selected.status === "remove" || selected.status === "forget"
                    ? "danger"
                    : "primary"
                }
                onClick={() => apply(selected)}
              >
                {task.pending ? "Working…" : labels[selected.status][2]}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
