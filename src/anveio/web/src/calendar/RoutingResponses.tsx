import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { prefix } from "./model";
import type { RoutingForm, ResponseRow } from "./routingModel";
import { useData } from "./client";
import { csv } from "./ical";
import { clock, dateIn, dayLabel } from "./time";
import { Loading, Modal, PageError, Title } from "./ui";

export function RoutingResponses({
  form,
  zone,
  close,
}: {
  form: RoutingForm;
  zone: string;
  close: () => void;
}) {
  const h24 = useOwner24HourTime();
  const [query, search] = useState("");
  const [filter, select] = useState("");
  const [id, inspect] = useState("");
  const [cursor, more] = useState("");
  const [previous, setPrevious] = useState<ResponseRow[]>([]);
  const { data, error, refresh } = useData<ResponseRow[]>(
    "routing-forms/" + form.id + "/responses?limit=250&cursor=" + cursor,
    true,
  );
  if (error) return <PageError error={error} reload={refresh} />;
  if (!data) return <Loading />;
  const rows = [...previous, ...data];
  const current = rows.find((r) => r.id === id);
  const shown = rows.filter(
    (r) =>
      (filter === "with"
        ? r.bookingUid
        : filter === "without"
          ? !r.bookingUid
          : filter === "fallback"
            ? r.fallback
            : true) &&
      [r.matched, r.eventTitle, ...r.hosts, ...Object.values(r.answers)]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const columns = new Map<string, string>();
  for (const r of rows)
    for (const [k, label] of Object.entries(r.labels)) if (!columns.has(k)) columns.set(k, label);
  const file = csv([
    ["Submitted (UTC)", "Route", "Link", "Booking", "Status", ...columns.values()],
    ...shown.map((r) => [
      r.createdAt,
      r.matched,
      r.eventTitle ?? "",
      r.bookingUid ?? "",
      r.bookingStatus ?? "",
      ...[...columns.keys()].map((k) => String(r.answers[k] ?? "")),
    ]),
  ]);
  const booked = rows.filter((r) => r.bookingUid).length;
  const format = (t: string) =>
    dayLabel(dateIn(t, zone), "long") + " · " + clock(t, zone, h24, true);
  return (
    <>
      <Title heading={form.name} sub="Form responses">
        <button className="quiet" onClick={close}>
          <ArrowLeft />
          Forms
        </button>
        <button
          className="av-icon"
          aria-label="Refresh responses"
          onClick={() => {
            setPrevious([]);
            more("");
            refresh();
          }}
        >
          <RefreshCw />
        </button>
        <a
          className="av-btn"
          download="anveio-responses.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(file)}
        >
          <Download />
          Export visible
        </a>
      </Title>
      <div className="av-stack">
        {data.length === 250 && (
          <button
            className="start"
            onClick={() => {
              setPrevious(rows);
              more(data.at(-1)!.id);
            }}
          >
            Include older responses
          </button>
        )}
        <div className="av-stats">
          <div className="av-surface">
            <small>Responses loaded</small>
            <h1>{rows.length}</h1>
          </div>
          <div className="av-surface">
            <small>Routed to a link</small>
            <h1>{rows.filter((r) => r.eventTypeId).length}</h1>
          </div>
          <div className="av-surface">
            <small>With booking</small>
            <h1>{booked}</h1>
          </div>
          <div className="av-surface">
            <small>Without booking</small>
            <h1>{rows.length - booked}</h1>
          </div>
        </div>
        <div className="av-row">
          <input
            type="search"
            placeholder="Search responses"
            aria-label="Search responses"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            className="av-auto"
            aria-label="Filter responses"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All responses</option>
            <option value="with">With booking</option>
            <option value="without">Without booking</option>
            <option value="fallback">Fallback</option>
          </select>
        </div>
        {!shown.length ? (
          <div className="av-surface av-empty">
            <h2>{rows.length ? "No matches" : "No responses yet"}</h2>
          </div>
        ) : (
          <div className="av-surface av-rows">
            {shown.map((r) => (
              <button key={r.id} className="av-item" onClick={() => inspect(r.id)}>
                <span className="av-item-body">
                  <strong>{String(Object.values(r.answers)[0] ?? r.matched)}</strong>
                  <small>
                    {r.matched}
                    {r.eventTitle ? " · " + r.eventTitle : ""}
                  </small>
                </span>
                <span className="av-actions">
                  <small>{format(r.createdAt)}</small>
                  <span className="av-badge">{r.bookingStatus ?? "No booking"}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      {current && (
        <Modal title={current.matched} close={() => inspect("")}>
          <div className="av-fields">
            <small>
              {format(current.createdAt)} · Form version {current.version}
            </small>
            {Object.entries(current.answers).map(([field, v]) => (
              <div key={field}>
                <small>{current.labels[field] ?? field}</small>
                <p>{String(v)}</p>
              </div>
            ))}
            <hr />
            <h3>Route history</h3>
            {current.checks.map((check) => (
              <div className="av-row" key={check.name}>
                <span>{check.name}</span>
                <small>{check.matched ? "Matched" : "Skipped"}</small>
              </div>
            ))}
            {current.fallback && <p>Used fallback</p>}
            {current.eventTitle && <strong>{current.eventTitle}</strong>}
            {!!current.hosts.length && <p>{current.hosts.join(", ")}</p>}
            {current.bookingUid && (
              <a className="av-btn" href={prefix + "/bookings?uid=" + current.bookingUid}>
                View booking
              </a>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
