import { useEffect, useState } from "react";
import {
  CalendarCheck,
  CalendarDays,
  Check,
  Clock3,
  Download,
  MapPin,
  TicketCheck,
  Users,
  Video,
  X,
} from "lucide-react";
import { absolute, api, useData, useTask } from "./client";
import { Backdrop, Photo, Program, SpeakerList } from "./EventArtwork";
import { EventPass } from "./CheckIn";
import { calendarFile } from "./ical";
import {
  eventPage,
  liveRegistration,
  ticketPage,
  type PublicEvent,
  type PublicSession,
  type Ticket,
} from "./eventModel";
import { prefix, profilePath, type BookInput } from "./model";
import { QuestionInputs } from "./QuestionsUI";
import { clock, dateIn, dayLabel, deviceZone, iso, rangeLabel } from "./time";
import { Avatar, Brand, CopyButton, ErrorLine, Loading, Modal, PageError, Zone } from "./ui";

function coverDate(start: string, zone: string) {
  const date = dateIn(start, zone);
  return {
    day: date.slice(8),
    month: new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(
      new Date(date + "T12:00Z"),
    ),
  };
}
export function EventCover({
  title,
  category,
  cover,
  owner = false,
}: {
  title: string;
  category: PublicEvent["category"];
  cover?: PublicEvent["cover"];
  owner?: boolean;
}) {
  if (cover)
    return (
      <div className="av-poster av-cover">
        <Photo url={cover.coverImageUrl} privatePhoto={owner} alt={title + " cover"} />
      </div>
    );
  return (
    <div aria-hidden="true" className={"av-poster " + category}>
      <span>{title}</span>
      <i />
      <small>Anveio</small>
    </div>
  );
}
function Signup({
  event: e,
  session,
  zone,
  close,
}: {
  event: PublicEvent;
  session: PublicSession;
  zone: string;
  close: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [usePhone, choosePhone] = useState(false);
  const [phone, setPhone] = useState("");
  const [tentative, maybe] = useState(false);
  const [notes, setNotes] = useState("");
  const [share, setShare] = useState(false);
  const [answers, answer] = useState<BookInput["bookingFieldsResponses"]>({});
  const [place, choose] = useState(
    e.locations.find((l) => !session.fullLocations.includes(l.id))?.id ?? e.locations[0]?.id ?? "",
  );
  const task = useTask();
  const full = session.full || session.fullLocations.includes(place);
  return (
    <Modal title="Registration" close={close}>
      <form
        className="av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(async () => {
            const t = await api<Ticket>("e/" + e.slug + "/register", {
              body: {
                sessionId: session.id,
                locationId: place || null,
                attendee: {
                  name,
                  ...(usePhone ? { phoneNumber: phone } : { email }),
                  timeZone: zone,
                },
                rsvpResponse: tentative ? "MAYBE" : "YES",
                notes,
                answers,
                shareName: share,
              },
            });
            location.replace(ticketPage(t.registration.receiptId));
          });
        }}
      >
        <div>
          <h3>{e.title}</h3>
          <p>{rangeLabel(session.startTime, session.endTime, zone)}</p>
        </div>
        {e.locations.length > 1 && (
          <label>
            Location
            <select value={place} onChange={(ev) => choose(ev.target.value)}>
              {e.locations.map((l) => (
                <option
                  key={l.id}
                  value={l.id}
                  disabled={!e.waitlistEnabled && session.fullLocations.includes(l.id)}
                >
                  {l.label}
                  {l.address ? " · " + l.address : ""}
                  {session.fullLocations.includes(l.id) ? " · Full" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Your name
          <input
            autoComplete="name"
            required
            maxLength={120}
            value={name}
            onChange={(ev) => setName(ev.target.value)}
          />
        </label>
        {usePhone ? (
          <label>
            Phone number
            <input
              type="tel"
              autoComplete="tel"
              required
              maxLength={32}
              placeholder="+1 555 010 1234"
              value={phone}
              onChange={(ev) => setPhone(ev.target.value)}
            />
          </label>
        ) : (
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(ev) => setEmail(ev.target.value)}
            />
          </label>
        )}
        <button type="button" className="quiet start" onClick={() => choosePhone(!usePhone)}>
          {usePhone ? "Use email instead" : "Use phone instead"}
        </button>
        <QuestionInputs fields={e.registrationFields} answers={answers} setAnswers={answer} />
        <label>
          Additional notes
          <textarea maxLength={2000} value={notes} onChange={(ev) => setNotes(ev.target.value)} />
        </label>
        <label className="av-check">
          <input type="checkbox" checked={tentative} onChange={(ev) => maybe(ev.target.checked)} />
          Mark me as maybe. A confirmed place still counts toward capacity.
        </label>
        {e.guestList === "names" && (
          <label className="av-check">
            <input type="checkbox" checked={share} onChange={(ev) => setShare(ev.target.checked)} />
            Show my name on the public guest list
          </label>
        )}
        {full && (
          <p>When a spot opens, check your private receipt to confirm within ten minutes.</p>
        )}
        <small>Keep the receipt link after you register. No email or text will be sent.</small>
        <ErrorLine>{task.error}</ErrorLine>
        <button className="primary large" disabled={task.pending || (full && !e.waitlistEnabled)}>
          {full ? "Join waitlist" : e.requiresApproval ? "Request a spot" : "Confirm registration"}
        </button>
      </form>
    </Modal>
  );
}
function firstSession(e: PublicEvent) {
  return (
    e.sessions.find((s) => !s.cancelledAt && s.endTime > iso(Date.now())) ?? e.sessions.at(-1)!
  );
}
export function EventLanding({ slug }: { slug: string }) {
  const { data: e, error, refresh } = useData<PublicEvent>("e/" + slug);
  const [zone, setZone] = useState(deviceZone);
  const [id, select] = useState(new URLSearchParams(location.search).get("session"));
  const [sign, open] = useState(false);
  if (error) return <PageError error={error} reload={refresh} />;
  if (!e) return <Loading />;
  const session = e.sessions.find((x) => x.id === id) ?? firstSession(e);
  const { day, month } = coverDate(session.startTime, zone);
  const place = e.locations[0];
  const address = eventPage(e.slug) + (e.sessions.length > 1 ? "?session=" + session.id : "");
  return (
    <main className="av-event-page" data-theme={e.theme ?? "system"}>
      {e.background && <Backdrop config={e.background} />}
      <header className="av-row">
        <Brand />
        <CopyButton text={absolute(address)} label="Share event" />
      </header>
      <div className="av-event-layout">
        <aside className="av-stack">
          <EventCover title={e.title} category={e.category} cover={e.cover} />
          {e.showPresentedBy && (
            <div className="av-stack">
              <h2 className="av-subheading">Presented by</h2>
              <hr />
              <a className="av-line" href={profilePath(e.organizer.username)}>
                <Avatar name={e.organizer.name} />
                <strong>{e.organizer.name}</strong>
              </a>
              {e.organizer.bio && <p>{e.organizer.bio}</p>}
              {e.hosts.length > 0 && (
                <>
                  <h2 className="av-subheading">Hosts</h2>
                  <hr />
                  {e.hosts.map((h, i) => (
                    <div key={i} className="av-line">
                      <Avatar name={h.name} />
                      {h.name}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
          {session.count !== null && session.count > 0 && (
            <>
              <h2 className="av-subheading av-line">
                <Users />
                {session.count} going
              </h2>
              <hr />
              {session.names.map((name, i) => (
                <div className="av-line" key={i}>
                  <Avatar name={name} />
                  {name}
                </div>
              ))}
            </>
          )}
        </aside>
        <div className="av-event-body av-stack">
          <h1>{e.title}</h1>
          {e.sessions.length > 1 && (
            <label>
              Session
              <select
                aria-label="Event session"
                value={session.id}
                onChange={(event) => select(event.target.value)}
              >
                {e.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {rangeLabel(s.startTime, s.endTime, zone)}
                    {s.cancelledAt ? " · Cancelled" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="av-stack">
            <div className="av-line">
              <div className="av-date-badge">
                <small>{month}</small>
                <strong>{day}</strong>
              </div>
              <div>
                <strong>{dayLabel(dateIn(session.startTime, zone), "long")}</strong>
                <p>
                  {clock(session.startTime, zone)} –{" "}
                  {dateIn(session.startTime, zone) !== dateIn(session.endTime, zone) &&
                    dayLabel(dateIn(session.endTime, zone)) + " "}
                  {clock(session.endTime, zone, false, true)}
                </p>
              </div>
            </div>
            <Zone value={zone} choose={setZone} />
            {place && (
              <div className="av-line">
                <span className="av-date-badge">
                  {place.type === "link" ? <Video /> : <MapPin />}
                </span>
                <div>
                  <strong>
                    {place.label}
                    {e.locations.length > 1 ? " and " + (e.locations.length - 1) + " more" : ""}
                  </strong>
                  <p>{place.address || "Joining instructions after confirmation"}</p>
                </div>
              </div>
            )}
          </div>
          <section className="av-register">
            <h2 className="av-subheading">Registration</h2>
            <div className="av-surface av-fields">
              {session.open ? (
                <>
                  <p>
                    {session.full
                      ? "This session is full. Join the queue for the next available seat."
                      : e.requiresApproval
                        ? "The host reviews each request."
                        : "Register to reserve your place."}
                  </p>
                  <button className="primary large" onClick={() => open(true)}>
                    {session.full
                      ? "Join waitlist"
                      : e.requiresApproval
                        ? "Request a spot"
                        : "Register"}
                  </button>
                </>
              ) : (
                <div className="av-stack av-event-closed">
                  <X />
                  <h2>Registration closed</h2>
                  <p>{session.closedReason}</p>
                </div>
              )}
            </div>
          </section>
          {e.description && (
            <section className="av-stack">
              <h2 className="av-subheading">About the event</h2>
              <hr />
              <p className="av-description">{e.description}</p>
            </section>
          )}
          <Program event={e} />
          {!!e.schedule.length && (
            <section className="av-stack">
              <h2 className="av-subheading">Schedule</h2>
              <hr />
              {e.schedule.map((entry, i) => (
                <div key={i} className="av-stack">
                  <div className="av-line">
                    <Clock3 />
                    <strong>
                      {entry.timeLabel ?? (entry.startTime ? clock(entry.startTime, zone) : "")}
                    </strong>
                    {entry.content}
                  </div>
                  {!!entry.people?.length && <SpeakerList people={entry.people} />}
                </div>
              ))}
            </section>
          )}
          {e.locations.length > 1 && (
            <section className="av-stack">
              <h2 className="av-subheading">Locations</h2>
              <hr />
              {e.locations.map((l) => (
                <p key={l.id}>
                  <strong>{l.label}</strong> {l.address}
                </p>
              ))}
            </section>
          )}
          <a className="av-line" href={prefix + "/upcoming/" + e.organizer.username}>
            <CalendarDays />
            All upcoming events
          </a>
        </div>
      </div>
      {sign && <Signup event={e} session={session} zone={zone} close={() => open(false)} />}
    </main>
  );
}
export function UpcomingEvents({ username }: { username: string }) {
  const { data: rows, error, refresh } = useData<PublicEvent[]>("upcoming/" + username);
  if (error) return <PageError error={error} reload={refresh} />;
  if (!rows) return <Loading />;
  const zone = deviceZone();
  return (
    <main className="av-event-page">
      <header className="av-row">
        <Brand />
        <a className="av-btn" href={profilePath(username)}>
          Booking links
        </a>
      </header>
      <div className="av-stack">
        <h1>Upcoming events</h1>
        {rows.length === 0 && (
          <div className="av-surface av-empty">
            <CalendarDays />
            <h2>No upcoming events</h2>
          </div>
        )}
        {rows
          .slice()
          .sort((a, b) => firstSession(a).startTime.localeCompare(firstSession(b).startTime))
          .map((e) => {
            const first = firstSession(e);
            return (
              <a key={e.slug} className="av-item av-surface" href={eventPage(e.slug)}>
                <div className="av-stack">
                  <p>{e.organizer.name}</p>
                  <h2>{e.title}</h2>
                  <p>{rangeLabel(first.startTime, first.endTime, zone)}</p>
                </div>
                <EventCover title={e.title} category={e.category} cover={e.cover} />
              </a>
            );
          })}
      </div>
    </main>
  );
}
const stateText = {
  confirmed: "You’re going",
  pending: "Waiting for approval",
  waitlisted: "You’re on the waitlist",
  offered: "A seat is available",
  expired: "Your offer has expired",
  declined: "Registration declined",
  cancelled: "Registration cancelled",
};
export function EventReceipt({ receipt }: { receipt: string }) {
  const { data: ticket, error, refresh } = useData<Ticket>("rsvp", false, receipt);
  const [removing, confirm] = useState(false);
  const task = useTask();
  const waiting =
    ticket?.registration.state === "waitlisted" ||
    ticket?.registration.state === "offered" ||
    ticket?.registration.state === "pending";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [waiting, refresh]);
  if (error) return <PageError error={error} reload={refresh} />;
  if (!ticket) return <Loading />;
  const { event: e, registration: r, position } = ticket;
  const session = e.sessions.find((x) => x.id === r.sessionId)!;
  const zone = r.attendee.timeZone;
  const action = (name: string, body: object = {}) =>
    task.run(async () => {
      await api("rsvp/" + name, { guest: receipt, version: r.version, body });
      confirm(false);
      refresh();
    });
  const confirmed = r.state === "confirmed";
  const file = calendarFile({
    uid: r.id,
    start: session.startTime,
    end: session.endTime,
    description: e.description,
    title: e.title,
    location: ticket.location,
    status: "accepted",
    updatedAt: r.updatedAt,
    version: r.version,
  });
  return (
    <main className="av-visitor" data-theme={e.theme ?? "system"}>
      <div className="av-surface av-result">
        <span className="av-success">
          {confirmed ? <Check /> : waiting ? <TicketCheck /> : <X />}
        </span>
        <h1>{stateText[r.state]}</h1>
        <div className="av-stack">
          <h2>{e.title}</h2>
          <p className="av-line">
            <CalendarCheck />
            {rangeLabel(session.startTime, session.endTime, zone)}
          </p>
          {ticket.location && (
            <p className="av-line">
              <MapPin />
              {ticket.location.startsWith("https://") ? (
                <a rel="noreferrer" target="_blank" href={ticket.location}>
                  {ticket.location}
                </a>
              ) : (
                ticket.location
              )}
            </p>
          )}
          {!!position && <p>Position {position} in the queue. Check this page for a seat offer.</p>}
          {r.offerUntil && (
            <>
              <p>
                Confirm by {clock(r.offerUntil, zone, false, true)} on{" "}
                {dayLabel(dateIn(r.offerUntil, zone))}.
              </p>
              <button className="primary" disabled={task.pending} onClick={() => action("confirm")}>
                Confirm your spot
              </button>
            </>
          )}
          {waiting && <button onClick={refresh}>Check status</button>}
          {confirmed &&
            e.state === "published" &&
            !r.checkedInAt &&
            session.startTime > iso(Date.now()) && (
              <div className="av-row av-wrap">
                <strong>{r.rsvpResponse === "MAYBE" ? "Maybe · Place reserved" : "Going"}</strong>
                <button
                  disabled={task.pending}
                  onClick={() =>
                    action("response", {
                      rsvpResponse: r.rsvpResponse === "MAYBE" ? "YES" : "MAYBE",
                    })
                  }
                >
                  {r.rsvpResponse === "MAYBE" ? "I’m going" : "Mark as maybe"}
                </button>
              </div>
            )}
          {confirmed &&
            e.state === "published" &&
            !session.cancelledAt &&
            r.checkInToken &&
            (r.checkedInAt ? (
              <p role="status">Checked in at {clock(r.checkedInAt, zone)}</p>
            ) : (
              <EventPass token={r.checkInToken} />
            ))}
          <small>
            Save this private link to check or change your registration. No email was sent.
          </small>
          <CopyButton text={absolute(ticketPage(receipt))} label="Copy receipt link" />
          {confirmed && (
            <a
              className="av-btn"
              download="anveio-event.ics"
              href={"data:text/calendar;charset=utf-8," + encodeURIComponent(file)}
            >
              <Download />
              Add to calendar
            </a>
          )}
          {liveRegistration(r) && !r.checkedInAt && session.startTime > iso(Date.now()) && (
            <button
              className="danger"
              disabled={task.pending}
              onClick={() => (removing ? action("cancel") : confirm(true))}
            >
              {removing
                ? "Yes, release my place"
                : r.state === "offered"
                  ? "I can’t make it"
                  : "Cancel registration"}
            </button>
          )}
          <ErrorLine>{task.error}</ErrorLine>
          <a href={eventPage(e.slug)}>Event details</a>
        </div>
      </div>
    </main>
  );
}
