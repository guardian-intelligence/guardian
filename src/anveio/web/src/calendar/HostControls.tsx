import { useState } from "react";
import { ArrowRightLeft, CalendarClock, ChevronDown } from "lucide-react";
import { useData, manage, useTask } from "./client";
import type { BookingContext, Booking } from "./model";
import type { Option } from "./staffBooking";
import { restrictionLabels, type AvailabilityOverride } from "./restrictions";
import { SlotReview } from "./SlotReview";
import { ErrorLine, Loading } from "./ui";
export function HostControls({
  data,
  b,
  refresh,
}: {
  data: BookingContext;
  b: Booking;
  refresh: () => void;
}) {
  const [action, select] = useState("");
  const [user, assign] = useState("");
  const [reason, change] = useState("");
  const task = useTask();
  const event = data.events.find((e) => e.id === b.eventTypeId);
  const base = "bookings/" + b.uid;
  const roster = useData<{ options: Option[] }>(
    action === "assign" ? base + "/reassignment-options?limit=50" : "",
    true,
  );
  function done() {
    select("");
    assign("");
    change("");
    refresh();
  }
  if (!event) return null;
  return (
    <>
      <div className="av-actions">
        {!action && (
          <>
            <button onClick={() => select("move")}>
              <CalendarClock />
              Reschedule
            </button>
            {event.mode === "roundRobin" &&
              b.status === "accepted" &&
              Date.parse(b.start) > Date.now() && (
                <button onClick={() => select("assign")}>
                  <ArrowRightLeft />
                  Reassign
                </button>
              )}
          </>
        )}
      </div>
      {action && (
        <div className="av-subgroup av-stack">
          <div className="av-row">
            <h3>{action === "move" ? "Move meeting" : "Reassign host"}</h3>
            <button className="quiet" onClick={() => select("")}>
              Back
            </button>
          </div>
          {action === "move" ? (
            <SlotReview data={data} event={event} booking={b} onMoved={done} />
          ) : roster.error ? (
            <ErrorLine>{roster.error}</ErrorLine>
          ) : !roster.data ? (
            <Loading />
          ) : (
            <>
              <label>
                New host
                <select value={user} onChange={(ev) => assign(ev.target.value)}>
                  <option value="">Automatic assignment</option>
                  {roster.data.options.map((h) => (
                    <option key={h.uuid} value={h.uuid} disabled={h.status !== "available"}>
                      {h.name}
                      {h.status === "unavailable" ? " (unavailable)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {!roster.data.options.some((h) => h.status === "available") && (
                <p>No other host is available for this meeting.</p>
              )}
              <label>
                Reason
                <textarea
                  value={reason}
                  maxLength={2000}
                  onChange={(ev) => change(ev.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={
                  task.pending || !roster.data.options.some((h) => h.status === "available")
                }
                onClick={() =>
                  void task.run(async () => {
                    await manage(
                      base + "/reassign",
                      { ...(user ? { userUuid: user } : {}), reason },
                      "POST",
                      b.version,
                    );
                    done();
                  })
                }
              >
                Confirm reassignment
              </button>
              <ErrorLine>{task.error}</ErrorLine>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function PrivateHistory({ b }: { b: Booking }) {
  const [open, show] = useState(false);
  const history = useData<{ items: AvailabilityOverride[] }>(
    open ? "bookings/" + b.uid + "/availability-overrides?version=" + b.version : "",
    true,
  );
  const routing = useData<{
    formSubmission: {
      form: { name: string };
      responses: { fieldId: string; label: string; displayValue: string }[];
    } | null;
    steps: { message: string; step: string }[];
  }>(open ? "bookings/" + b.uid + "/routing-trace?version=" + b.version : "", true);
  const form = routing.data?.formSubmission;
  return (
    <details onToggle={(ev) => show(ev.currentTarget.open)}>
      <summary>
        History
        <ChevronDown />
      </summary>
      <div className="av-stack">
        {b.history.map((h, i) => (
          <p key={i}>
            {new Date(h.at).toLocaleString()} · {h.action} {h.reason}
          </p>
        ))}
        <ErrorLine>{history.error || routing.error}</ErrorLine>
        {history.data?.items.map((h) => (
          <div key={h.id}>
            <strong>Organizer override · {h.hostName}</strong>
            <p>
              {new Date(h.start).toLocaleString()} · {h.actorName}
            </p>
            <small>
              {h.restrictions.map((c) => restrictionLabels[c]).join(", ") ||
                "No restrictions skipped"}
            </small>
          </div>
        ))}
        {form && (
          <>
            <h3>{form.form.name}</h3>
            <p>{routing.data?.steps.find((x) => x.step === "selection")?.message}</p>
            {form.responses.map((f) => (
              <div key={f.fieldId}>
                <small>{f.label}</small>
                <p>{f.displayValue}</p>
              </div>
            ))}
          </>
        )}
      </div>
    </details>
  );
}
