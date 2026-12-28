import { useState } from "react";
import { Users } from "lucide-react";
import { manage, useTask } from "./client";
import { active, type Booking, type BookingContext } from "./model";
import { iso } from "./time";
import { ErrorLine } from "./ui";

export function SeatReview({
  b,
  data,
  refresh,
}: {
  b: Booking;
  data: BookingContext;
  refresh: () => void;
}) {
  const [selected, pick] = useState<string[]>([]);
  const [declining, decline] = useState(false);
  const [reason, write] = useState("");
  const task = useTask();
  if (!b.sessionUid) return null;
  const seats = data.bookings.filter((item) => item.sessionUid === b.sessionUid);
  const live = seats.filter(active);
  const pending = live.filter((r) => r.status === "pending");
  const capacity = data.events.find((e) => e.id === b.eventTypeId)?.seats?.seatsPerTimeSlot;
  const current = live.filter((r) => selected.includes(r.seatUid!));
  const canReview = b.seatApproval && b.start > iso(Date.now());
  function apply(op: "confirm" | "decline") {
    return task.run(async () => {
      const decision = current.filter((r) => op === "decline" || r.status === "pending");
      if (!decision.length) return;
      await manage("bookings/" + b.sessionUid + "/seats/" + op, {
        seatUids: decision.map((r) => r.seatUid),
        versions: Object.fromEntries(decision.map((r) => [r.seatUid, r.version])),
        ...(op === "decline" ? { reason } : {}),
      });
      decline(false);
      write("");
      pick([]);
      refresh();
    });
  }
  return (
    <section className="av-subgroup av-stack" aria-label="Meeting seats">
      <div className="av-row">
        <h3 className="av-line">
          <Users />
          Meeting seats
        </h3>
        <span className="av-badge">
          {live.length}
          {capacity ? " / " + capacity : ""} occupied
        </span>
      </div>
      <small>
        {pending.length} awaiting review · {live.length - pending.length} confirmed
      </small>
      {!!canReview && !!pending.length && (
        <button
          className="start"
          onClick={() => pick(pending.slice(0, 500).map((r) => r.seatUid!))}
        >
          {pending.length > 500 ? "Select first 500 pending" : "Select pending"}
        </button>
      )}
      <div className="av-roster">
        {seats.map((row) => (
          <label className="av-check" key={row.uid}>
            {canReview && active(row) && (
              <input
                type="checkbox"
                aria-label={"Select seat for " + (row.attendee.email || row.attendee.phoneNumber)}
                checked={selected.includes(row.seatUid!)}
                disabled={
                  task.pending || (!selected.includes(row.seatUid!) && selected.length >= 500)
                }
                onChange={(e) =>
                  pick(
                    e.target.checked
                      ? [...selected, row.seatUid!]
                      : selected.filter((id) => id !== row.seatUid),
                  )
                }
              />
            )}
            <span>
              {row.attendee.name}
              {row.uid === b.uid ? " · Current" : ""}
              <small>{row.attendee.email || row.attendee.phoneNumber}</small>
            </span>
            <small>{row.status}</small>
          </label>
        ))}
      </div>
      {canReview &&
        !!current.length &&
        (declining ? (
          <>
            <label>
              Reason for declining
              <textarea
                rows={2}
                maxLength={1000}
                value={reason}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <small>Declining removes even confirmed seats from this meeting.</small>
            <div className="av-actions end">
              <button onClick={() => decline(false)}>Back</button>
              <button className="danger" disabled={task.pending} onClick={() => apply("decline")}>
                Decline {current.length} {current.length === 1 ? "seat" : "seats"}
              </button>
            </div>
          </>
        ) : (
          <div className="av-actions">
            <button
              className="primary"
              disabled={task.pending || !current.some((r) => r.status === "pending")}
              onClick={() => apply("confirm")}
            >
              Confirm selected
            </button>
            <button className="danger" disabled={task.pending} onClick={() => decline(true)}>
              Decline selected
            </button>
            <button className="quiet" onClick={() => pick([])}>
              Clear
            </button>
          </div>
        ))}
      <ErrorLine>{task.error}</ErrorLine>
      <small>
        Each guest manages their own seat. Changes to the meeting location apply to all active
        seats.
      </small>
    </section>
  );
}
