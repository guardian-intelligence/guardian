import { useRouter } from "@tanstack/react-router";
import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Download,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { EventAudience } from "./EventAudience";
import { EventPageEditor } from "./EventPageEditor";
import { EventHosts } from "./EventRoster";
import { Door } from "./CheckIn";
import { absolute, manage, useData, useTask } from "./client";
import { asInstant, EventEditor, localValue } from "./EventEditor";
import { EventCover } from "./PublicEvent";
import {
  eventPage,
  liveRegistration,
  statuses,
  type Gathering,
  type Registration,
} from "./eventModel";
import { csv } from "./ical";
import { prefix, type Dashboard } from "./model";
import { dayAt, iso, rangeLabel, today } from "./time";
import {
  CopyButton,
  ErrorLine,
  Loading,
  Modal,
  OpenLink,
  PageError,
  Segments,
  Title,
  Toggle,
} from "./ui";

function Extra({
  event: e,
  what,
  done,
  close,
}: {
  event: Gathering;
  what: "session" | "location";
  done: () => void;
  close: () => void;
}) {
  const [url, online] = useState(false);
  const [title, set] = useState("");
  const [address, place] = useState("");
  const [capacity, limit] = useState(0);
  const day = dayAt(today(e.timeZone), 7);
  const [start, begin] = useState(day + "T16:00");
  const [end, finish] = useState(day + "T17:00");
  const task = useTask();
  return (
    <Modal title={"Add " + what} close={close}>
      <form
        className="av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(async () => {
            const body =
              what === "session"
                ? { startTime: asInstant(start, e.timeZone), endTime: asInstant(end, e.timeZone) }
                : {
                    label: title,
                    capacity: capacity || null,
                    ...(url ? { type: "link", link: address } : { type: "address", address }),
                  };
            await manage("events/" + e.id + "/" + what + "s", body, "POST", e.version);
            done();
          });
        }}
      >
        {what === "session" ? (
          <>
            <p>{e.timeZone}</p>
            <label>
              Starts
              <input
                required
                type="datetime-local"
                value={start}
                onChange={(ev) => begin(ev.target.value)}
              />
            </label>
            <label>
              Ends
              <input
                required
                type="datetime-local"
                value={end}
                onChange={(ev) => finish(ev.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <label>
              Label
              <input value={title} maxLength={100} onChange={(ev) => set(ev.target.value)} />
            </label>
            <Toggle label="Online" checked={url} onChange={online} />
            <label>
              {url ? "URL" : "Address"}
              <input
                value={address}
                type={url ? "url" : "text"}
                required
                onChange={(ev) => place(ev.target.value)}
              />
            </label>
            <label>
              Capacity
              <input
                value={capacity || ""}
                placeholder="No location limit"
                type="number"
                min={1}
                max={100000}
                onChange={(ev) => limit(+ev.target.value)}
              />
            </label>
          </>
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <button className="primary" disabled={task.pending}>
          Add {what}
        </button>
      </form>
    </Modal>
  );
}
function Attendees({ event: e }: { event: Gathering }) {
  const h24 = useOwner24HourTime();
  const path = "events/" + e.id;
  const [session, pick] = useState("");
  const [filter, stage] = useState("");
  const [query, search] = useState("");
  const list = useData<Registration[]>(
    path + "/bookings" + (session ? "?sessionId=" + session : ""),
    true,
  );
  const task = useTask();
  const rows =
    list.data?.filter(
      (r) =>
        (r.attendee.name + " " + (r.attendee.email || r.attendee.phoneNumber))
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (!filter || filter === r.state),
    ) ?? [];
  const count = (state: string) => list.data?.filter((r) => r.state === state).length ?? 0;
  const act = (target: string, body: object = {}, remove = false) =>
    task.run(async () => {
      await manage(path + "/registrations/" + target, body, remove ? "DELETE" : "POST");
      list.refresh();
    });
  const file = () =>
    csv([
      ["Name", "Email", "Phone", "Start", "Location", "Registration", "RSVP", "Checked in"],
      ...rows.map((r) => [
        r.attendee.name,
        r.attendee.email,
        r.attendee.phoneNumber ?? "",
        e.sessions.find((x) => x.id === r.sessionId)?.startTime ?? "",
        e.locations.find((x) => x.id === r.locationId)?.label ?? "",
        r.state,
        r.rsvpResponse ?? "YES",
        r.checkedInAt ?? "",
      ]),
    ]);
  return (
    <div className="av-stack">
      <div className="av-row av-wrap">
        <h2>Guests</h2>
        <div className="av-actions">
          <Door event={e} session={session} refresh={list.refresh} />
          <button className="av-icon" aria-label="Refresh guests" onClick={list.refresh}>
            <RefreshCw />
          </button>
          {count("pending") > 0 && (!filter || filter === "pending") && (
            <button
              onClick={() =>
                act("approve-all", { ...(session ? { sessionId: session } : {}), search: query })
              }
              disabled={task.pending}
            >
              Approve pending
            </button>
          )}
          {rows.length > 0 && (
            <a
              className="av-btn"
              download="event-guests.csv"
              href={"data:text/csv;charset=utf-8," + encodeURIComponent(file())}
            >
              <Download />
              Export
            </a>
          )}
        </div>
      </div>
      <div className="av-actions">
        {e.kind === "series" && (
          <select
            className="av-auto"
            aria-label="Filter by session"
            value={session}
            onChange={(ev) => pick(ev.target.value)}
          >
            <option value="">All sessions</option>
            {e.sessions.map((x) => (
              <option key={x.id} value={x.id}>
                {localValue(x.startTime, e.timeZone).replace("T", " ")}
              </option>
            ))}
          </select>
        )}
        <select
          className="av-auto"
          aria-label="Registration status"
          value={filter}
          onChange={(ev) => stage(ev.target.value)}
        >
          <option value="">All registrations ({list.data?.length ?? 0})</option>
          {statuses.map((value) => (
            <option key={value} value={value}>
              {value} ({count(value)})
            </option>
          ))}
        </select>
        <div className="av-search">
          <Search />
          <input
            placeholder="Find a guest"
            aria-label="Find a guest"
            value={query}
            onChange={(ev) => search(ev.target.value)}
          />
        </div>
      </div>
      <ErrorLine>{task.error || list.error}</ErrorLine>
      {list.data && rows.length === 0 && (
        <div className="av-empty av-surface">
          <p>{list.data.length ? "No matching guests." : "No registrations yet."}</p>
        </div>
      )}
      {!!rows.length && (
        <section className="av-surface av-rows">
          {rows.map((r) => {
            const place = e.locations.find((l) => l.id === r.locationId);
            const session = e.sessions.find((x) => x.id === r.sessionId)!;
            const canReview =
              liveRegistration(r) && !r.checkedInAt && session.startTime > iso(Date.now());
            return (
              <div key={r.id} className="av-item av-wrap">
                <div className="av-item-body">
                  <strong>
                    {r.attendee.name} · {r.state}
                    {r.rsvpResponse === "MAYBE" ? " · Maybe" : ""}
                  </strong>
                  <p>{r.attendee.email || r.attendee.phoneNumber}</p>
                  {e.kind === "series" && (
                    <small>{rangeLabel(session.startTime, session.endTime, e.timeZone, h24)}</small>
                  )}
                  {place && (
                    <small>
                      {place.label || (place.type === "address" ? place.address : "Online")}
                    </small>
                  )}
                  {(r.notes || Object.keys(r.answers).length > 0) && (
                    <details>
                      <summary>Registration details</summary>
                      <p>{r.notes}</p>
                      {Object.entries(r.answers).map(([k, v]) => (
                        <p key={k}>
                          {e.registrationFields.find((q) => q.slug === k)?.label ?? k} · {String(v)}
                        </p>
                      ))}
                    </details>
                  )}
                </div>
                <div className="av-actions">
                  {r.state === "confirmed" && (
                    <button
                      disabled={task.pending}
                      onClick={() => act(r.id + "/check-in", {}, !!r.checkedInAt)}
                    >
                      <Check />
                      {r.checkedInAt ? "Undo check-in" : "Check in"}
                    </button>
                  )}
                  {canReview && r.state !== "confirmed" && (
                    <button
                      className="primary"
                      disabled={task.pending}
                      onClick={() => act(r.id + "/approve")}
                    >
                      Approve
                    </button>
                  )}
                  {canReview && (
                    <button
                      className="danger"
                      disabled={task.pending}
                      onClick={() => act(r.id + "/decline")}
                    >
                      {r.state === "confirmed" ? "Remove" : "Decline"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
function EventDetail({
  event: e,
  data,
  refresh,
}: {
  event: Gathering;
  data: Dashboard;
  refresh: () => void;
}) {
  const h24 = useOwner24HourTime();
  const router = useRouter();
  const [modal, show] = useState<
    "" | "page" | "edit" | "location" | "session" | "cancel" | "remove"
  >("");
  const close = () => show("");
  const done = () => {
    refresh();
    close();
  };
  const task = useTask();
  const path = "events/" + e.id;
  const act = (op: string, remove = false) =>
    task.run(async () => {
      await manage(path + op, {}, remove ? "DELETE" : "POST", e.version);
      if (!op && remove) router.history.push(prefix + "/events");
      else done();
    });
  return (
    <>
      <Title
        heading={e.title}
        sub={
          e.state === "draft"
            ? "Draft · Registration is closed."
            : e.state === "cancelled"
              ? "Cancelled"
              : e.visibility === "UNLISTED"
                ? "Unlisted event"
                : "Listed on your local events page"
        }
      >
        <a className="av-btn" href={prefix + "/events"}>
          <ArrowLeft />
          Events
        </a>
        {e.state !== "cancelled" && (
          <>
            <button onClick={() => show("page")}>Event page</button>
            <button onClick={() => show("edit")}>Edit event</button>
          </>
        )}
        {e.state === "draft" && (
          <button className="primary" disabled={task.pending} onClick={() => act("/publish")}>
            Open registration
          </button>
        )}
        {e.state === "published" && (
          <>
            <OpenLink href={eventPage(e.slug)} />
            <CopyButton label="Copy event link" text={absolute(eventPage(e.slug))} />
          </>
        )}
      </Title>
      <div className="av-stack">
        <ErrorLine>{task.error}</ErrorLine>
        <section className="av-event-meta">
          <EventCover
            title={e.title}
            category={e.category}
            cover={e.cover}
            owner={e.state !== "published"}
          />
          <div className="av-stack">
            <h2 className="av-subheading">
              {e.kind === "series" ? "Series" : "Single event"} ·{" "}
              {e.capacity ? e.capacity + (e.capacity === 1 ? " seat" : " seats") : "Unlimited"}
            </h2>
            <p>{e.description}</p>
            <EventHosts event={e} data={data} refresh={refresh} />
            {e.state === "draft" && (
              <p>Opening registration creates a local page. No invitations will be sent.</p>
            )}
            {e.sessions.map((row) => (
              <div className="av-row av-wrap" key={row.id}>
                <span className="av-line">
                  <CalendarDays />
                  {rangeLabel(row.startTime, row.endTime, e.timeZone, h24)}
                </span>
                {row.cancelledAt ? (
                  <small>Cancelled</small>
                ) : (
                  e.state !== "cancelled" &&
                  e.kind === "series" &&
                  e.sessions.filter((x) => !x.cancelledAt).length > 1 &&
                  row.startTime > iso(Date.now()) && (
                    <button
                      className="quiet danger"
                      onClick={() => act("/sessions/" + row.id + "/cancel")}
                    >
                      Cancel session
                    </button>
                  )
                )}
              </div>
            ))}
            {e.locations.map((l) => (
              <div className="av-row" key={l.id}>
                <span className="av-line">
                  <MapPin />
                  {l.label} {l.type === "address" ? l.address : l.link}
                  {l.capacity && " · " + l.capacity + (l.capacity === 1 ? " seat" : " seats")}
                </span>
                {e.state !== "cancelled" && (
                  <button
                    className="av-icon quiet"
                    aria-label="Remove location"
                    onClick={() => act("/locations/" + l.id, true)}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            ))}
            {e.state !== "cancelled" && (
              <div className="av-actions">
                <button onClick={() => show("location")}>
                  <Plus />
                  Add location
                </button>
                {e.kind === "series" && (
                  <button onClick={() => show("session")}>
                    <Plus />
                    Add session
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
        {e.state !== "draft" && (
          <>
            <EventAudience event={e} />
            <Attendees event={e} />
          </>
        )}
        <details className="av-subgroup">
          <summary>Event history</summary>
          {e.history.map((row, i) => (
            <p key={i}>
              {localValue(row.at, e.timeZone).replace("T", " ")} · {row.action.replaceAll("_", " ")}{" "}
              {row.reason}
            </p>
          ))}
        </details>
        {e.state !== "cancelled" && (
          <button
            className="danger quiet start"
            onClick={() => show(e.state === "draft" ? "remove" : "cancel")}
          >
            {e.state === "draft" ? "Delete draft" : "Cancel event"}
          </button>
        )}
      </div>
      {modal === "page" && <EventPageEditor event={e} close={done} refresh={refresh} />}
      {modal === "edit" && (
        <EventEditor data={data} existing={e} zone={e.timeZone} done={done} close={close} />
      )}
      {(modal === "session" || modal === "location") && (
        <Extra event={e} what={modal} close={close} done={done} />
      )}
      {(modal === "cancel" || modal === "remove") && (
        <Modal
          title={modal === "cancel" ? "Cancel this event?" : "Delete this draft?"}
          close={close}
        >
          <div className="av-fields">
            <p>
              {modal === "cancel"
                ? "All upcoming sessions and their registrations will close. No messages will be sent."
                : "This draft will be removed from the workspace."}
            </p>
            <ErrorLine>{task.error}</ErrorLine>
            <button
              className="danger"
              disabled={task.pending}
              onClick={() => (modal === "cancel" ? act("/cancel") : act("", true))}
            >
              Confirm
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function EventsPage({ data, id }: { data: Dashboard; id: string }) {
  const h24 = useOwner24HourTime();
  const { data: events, error, refresh } = useData<Gathering[]>("events", true);
  const router = useRouter();
  const [creating, show] = useState(false);
  const [stage, choose] = useState<"upcoming" | "draft" | "past">("upcoming");
  if (error) return <PageError error={error} reload={refresh} />;
  if (!events) return <Loading />;
  if (id) {
    const e = events.find((e) => e.id === id);
    return e ? (
      <EventDetail data={data} event={e} refresh={refresh} />
    ) : (
      <PageError error="This event could not be found." />
    );
  }
  const rows = events.filter((e) =>
    stage === "draft"
      ? e.state === "draft"
      : e.state !== "draft" &&
        (stage === "upcoming") ===
          (e.state === "published" &&
            e.sessions.some((x) => !x.cancelledAt && x.endTime > iso(Date.now()))),
  );
  return (
    <>
      <Title
        heading="Events"
        sub="Host an event on a fixed date or open a series for registration."
      >
        <OpenLink href={prefix + "/upcoming/" + data.profile.username} label="Public events" />
        <button className="primary" onClick={() => show(true)}>
          <Plus />
          New event
        </button>
      </Title>
      <div className="av-stack">
        <div>
          <Segments
            label="Show events"
            values={[
              ["upcoming", "Upcoming"],
              ["draft", "Drafts"],
              ["past", "Past and cancelled"],
            ]}
            value={stage}
            choose={choose}
          />
        </div>
        {!rows.length ? (
          <div className="av-surface av-empty">
            <CalendarDays />
            <h2>
              {stage === "upcoming"
                ? "No upcoming events"
                : stage === "draft"
                  ? "No drafts"
                  : "No past events"}
            </h2>
            <p>
              {stage === "upcoming"
                ? "Create an event and share one page with your guests."
                : "Your events will appear here."}
            </p>
          </div>
        ) : (
          <section className="av-surface av-rows">
            {rows.map((e) => (
              <a key={e.id} className="av-item" href={prefix + "/events/" + e.id}>
                <div className="av-stack">
                  <strong>{e.title}</strong>
                  <p>
                    {rangeLabel(e.sessions[0]!.startTime, e.sessions[0]!.endTime, e.timeZone, h24)}
                  </p>
                  <small>
                    {data.teams.find((t) => t.id === e.teamId)?.name &&
                      data.teams.find((t) => t.id === e.teamId)!.name + " · "}
                    {e.state}
                    {e.kind === "series" ? " · " + e.sessions.length + " sessions" : ""}
                  </small>
                </div>
                <EventCover
                  title={e.title}
                  category={e.category}
                  cover={e.cover}
                  owner={e.state !== "published"}
                />
              </a>
            ))}
          </section>
        )}
      </div>
      {creating && (
        <EventEditor
          data={data}
          zone={data.profile.timeZone}
          close={() => show(false)}
          done={(e) => router.history.push(prefix + "/events/" + e.id)}
        />
      )}
    </>
  );
}
