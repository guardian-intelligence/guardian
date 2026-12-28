import { useEffect, useState } from "react";
import { ChevronRight, Plane } from "lucide-react";
import { manage, useData, useLiveChecks, useTask } from "./client";
import type { TravelPlan, Trip } from "./model";
import { dayAt, dayLabel, today } from "./time";
import { ErrorLine, Modal, Toggle, Zone } from "./ui";

const endpoint = "me/travel-schedules";
const city = (zone: string) => zone.replaceAll("_", " ");
const active = (trip: Trip) =>
  trip.startDate <= today(trip.timeZone) && (!trip.endDate || trip.endDate >= today(trip.timeZone));
const dates = (trip: Trip) =>
  dayLabel(trip.startDate, "compact") +
  (trip.endDate === trip.startDate
    ? ""
    : trip.endDate
      ? " – " + dayLabel(trip.endDate, "compact")
      : " onwards");

function EditTrip({ base, trip, close }: { base: string; trip: Trip | null; close: () => void }) {
  const task = useTask();
  const [zone, selectZone] = useState(trip?.timeZone ?? base);
  const first = today(base);
  const [from, start] = useState(trip?.startDate ?? first);
  const [to, finish] = useState(trip?.endDate ?? dayAt(from, 6));
  const [open, forever] = useState(trip?.endDate === null);
  const [remove, confirm] = useState(false);
  const min = trip && trip.startDate < first ? trip.startDate : first;
  function save() {
    void task.run(async () => {
      const path = trip ? endpoint + "/" + trip.id : endpoint;
      await manage(
        path,
        remove ? {} : { startDate: from, endDate: open ? null : to, timeZone: zone },
        remove ? "DELETE" : trip ? "PATCH" : "POST",
        trip?.version,
      );
      close();
    });
  }
  return (
    <Modal
      title={remove ? "Remove trip?" : trip ? "Edit trip" : "Schedule timezone change"}
      close={() => {
        if (!task.pending) close();
      }}
    >
      <div className="av-stack" inert={task.pending}>
        {remove && trip ? (
          <p>
            Your default hours will return to {city(base)} for {dates(trip)}. Booked meetings and
            one-off invitations keep their times.
          </p>
        ) : (
          <>
            <div className="av-stack av-trip-zone">
              <strong>Destination time zone</strong>
              <Zone value={zone} choose={selectZone} />
            </div>
            <div className="av-dates">
              <label>
                First day
                <input
                  type="date"
                  value={from}
                  min={min}
                  max="2099-12-31"
                  onChange={(e) => {
                    const value = e.target.value;
                    start(value);
                    if (value > to) finish(value);
                  }}
                />
              </label>
              {!open && (
                <label>
                  Last day
                  <input
                    type="date"
                    value={to}
                    min={from || min}
                    max="2099-12-31"
                    onChange={(e) => finish(e.target.value)}
                  />
                </label>
              )}
            </div>
            <Toggle label="No end date" checked={open} onChange={forever} />
            <small>
              Dates use local time at your destination.
              {open
                ? " Your hours stay in this time zone until you change or remove the trip."
                : " After the last day, your hours return to " + city(base) + "."}{" "}
              Existing bookings and one-off offers keep their times.
            </small>
            {zone === base && <small>This is already your default schedule’s time zone.</small>}
          </>
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions">
          {trip && !remove && (
            <button
              className="danger"
              type="button"
              onClick={() => {
                confirm(true);
                task.setError("");
              }}
            >
              Remove trip
            </button>
          )}
          <button
            type="button"
            className="av-trip-cancel"
            onClick={() => {
              if (remove) {
                confirm(false);
                task.setError("");
              } else close();
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className={remove ? "danger" : "primary"}
            disabled={task.pending || (!remove && (!from || (!open && (!to || to < from))))}
            onClick={save}
          >
            {remove ? "Confirm removal" : trip ? "Save trip" : "Add trip"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function TravelSchedule({ scheduleId }: { scheduleId: string | undefined }) {
  useEffect(() => {
    if (location.hash === "#travel")
      document.getElementById("travel")?.scrollIntoView({ block: "center" });
  }, []);
  const plan = useData<TravelPlan>(endpoint, true);
  const [edit, open] = useState<Trip | null | undefined>(undefined);
  useLiveChecks(edit === undefined, plan.refresh, 60000);
  const data = plan.data;
  return (
    <section id="travel" className="av-stack av-subgroup av-trips" aria-label="Travel schedule">
      <div>
        <strong className="av-actions">
          <Plane />
          Travel schedule
        </strong>
        <small>
          Keep your usual working hours in another time zone. Trips follow the saved default
          schedule.
        </small>
      </div>
      {!!plan.error && (
        <>
          <ErrorLine>{plan.error}</ErrorLine>
          <button type="button" onClick={plan.refresh}>
            Reload trips
          </button>
        </>
      )}
      {data && data.scheduleId !== scheduleId && (
        <small>Save the default schedule to apply trips to it.</small>
      )}
      {!!data?.items.length && (
        <div className="av-trip-list">
          {data.items.map((t) => (
            <button className="quiet" type="button" key={t.id} onClick={() => open(t)}>
              <span>
                <strong>{city(t.timeZone)}</strong>
                <small>{dates(t)}</small>
              </span>
              {active(t) && <span className="av-trip-now">Active</span>}
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      <button type="button" disabled={!data} onClick={() => open(null)}>
        Schedule timezone change
      </button>
      {data && edit !== undefined && (
        <EditTrip
          base={data.baseTimeZone}
          trip={edit}
          close={() => {
            open(undefined);
            plan.refresh();
          }}
        />
      )}
    </section>
  );
}
