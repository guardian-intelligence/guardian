import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { manage, useTask, useData } from "./client";
import type { CalendarInfo, Interval } from "./calendarModel";
import { prefix } from "./model";
import { rangeLabel, validDay, wall, instants, iso, dayAt, today } from "./time";
import { ErrorLine, Loading, Modal, PageError } from "./ui";
type Row = {
  id: string;
  title: string;
  description: string;
  location: string;
  version: number;
  status: string;
  kind: string;
  start: { time: string };
  end: { time: string };
};
type Props = { source: CalendarInfo; close: () => void; done: () => void };
function Edit({ source, existing, done, close }: Props & { existing?: Row | undefined }) {
  const zone = source.timeZone;
  function local(stamp?: string) {
    if (!stamp) return "";
    const v = wall(stamp, zone);
    return v.date + "T" + v.time;
  }
  function parse(input: string) {
    const times = instants(input.slice(0, 10), input.slice(11, 16), zone);
    if (times.length !== 1)
      throw new Error("That local time is missing or repeated. Choose an unambiguous time.");
    return iso(times[0]!);
  }
  const [title, rename] = useState(existing?.title ?? "");
  const [start, from] = useState(local(existing?.start.time));
  const [end, to] = useState(local(existing?.end.time));
  const [location, at] = useState(existing?.location ?? "");
  const [description, describe] = useState(existing?.description ?? "");
  const [status, select] = useState(existing?.status ?? "confirmed");
  const task = useTask();
  return (
    <form
      className="av-fields"
      onSubmit={(e) => {
        e.preventDefault();
        void task.run(async () => {
          const base = "calendars/" + source.id + "/events";
          const fields = { title, location, description, status };
          if (existing)
            await manage(
              base + "/" + existing.id,
              { ...fields, start: { time: parse(start) }, end: { time: parse(end) } },
              "PATCH",
              existing.version,
            );
          else await manage(base, { ...fields, start: parse(start), end: parse(end) });
          done();
        });
      }}
    >
      <label>
        Title
        <input required value={title} maxLength={140} onChange={(e) => rename(e.target.value)} />
      </label>
      <small>{zone.replaceAll("_", " ")}</small>
      <div className="av-row">
        <label>
          Starts
          <input
            type="datetime-local"
            required
            value={start}
            onChange={(e) => from(e.target.value)}
          />
        </label>
        <label>
          Ends
          <input
            required
            type="datetime-local"
            min={start}
            value={end}
            onChange={(e) => to(e.target.value)}
          />
        </label>
      </div>
      <label>
        Location
        <input value={location} maxLength={250} onChange={(e) => at(e.target.value)} />
      </label>
      <label>
        Details
        <textarea value={description} maxLength={2000} onChange={(e) => describe(e.target.value)} />
      </label>
      <label>
        Status
        <select value={status} onChange={(e) => select(e.target.value)}>
          <option value="confirmed">Confirmed</option>
          <option value="tentative">Tentative</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>
      <ErrorLine>{task.error}</ErrorLine>
      <div className="av-actions end">
        <button type="button" onClick={close}>
          Back
        </button>
        <button disabled={task.pending} className="primary">
          Save entry
        </button>
      </div>
    </form>
  );
}
export function CalendarEntries({ source, done, close }: Props) {
  const h24 = useOwner24HourTime();
  const [editing, edit] = useState<Row | "new">();
  const [from, set] = useState(today(source.timeZone));
  const through = dayAt(from, 30);
  const busy = useData<Interval[]>(
    source.readOnly
      ? "calendars/busy-times?" +
          new URLSearchParams({
            calendar: source.id,
            dateFrom: from,
            dateTo: through,
            timeZone: source.timeZone,
          })
      : "",
    true,
  );
  const events = useData<Row[]>(!source.readOnly ? "calendars/" + source.id + "/events" : "", true);
  const result = source.readOnly ? busy : events;
  return (
    <Modal title={source.name} close={close} wide>
      {editing ? (
        <Edit
          source={source}
          existing={editing === "new" ? undefined : editing}
          close={() => edit(undefined)}
          done={() => {
            edit(undefined);
            events.refresh();
            done();
          }}
        />
      ) : (
        <div className="av-stack">
          {source.readOnly ? (
            <div className="av-row">
              <label>
                Busy times from
                <input
                  type="date"
                  value={from}
                  onChange={(e) => {
                    if (validDay(e.target.value)) set(e.target.value);
                  }}
                />
              </label>
              <small>
                Through {through} · {source.timeZone}
              </small>
            </div>
          ) : (
            <div className="av-row">
              <small>{source.timeZone} · Local entries only</small>
              <button onClick={() => edit("new")}>
                <Plus />
                Add entry
              </button>
            </div>
          )}
          {result.error ? (
            <PageError error={result.error} reload={result.refresh} />
          ) : !result.data ? (
            <Loading />
          ) : !result.data.length ? (
            <div className="av-empty">
              <CalendarDays />
              <p>{source.readOnly ? "No busy times in this period." : "No entries yet."}</p>
            </div>
          ) : (
            <div className="av-rows av-surface">
              {busy.data?.map((x) => (
                <div className="av-item" key={x.start}>
                  {rangeLabel(x.start, x.end, source.timeZone, h24)}
                </div>
              ))}
              {events.data?.map((x) => (
                <div className="av-item" key={x.id}>
                  <div className="av-item-body">
                    <strong>{x.title}</strong>
                    <small>{rangeLabel(x.start.time, x.end.time, source.timeZone, h24)}</small>
                    <small>{x.status}</small>
                  </div>
                  {x.kind === "booking" ? (
                    <a className="av-btn" href={prefix + "/bookings?uid=" + x.id}>
                      View booking
                    </a>
                  ) : (
                    <button onClick={() => edit(x)}>Edit</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
