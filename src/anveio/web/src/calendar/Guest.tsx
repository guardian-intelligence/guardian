import { useGuestClock } from "./visitorTime";
import { deadlineLabel } from "./deadline";
import { embedAction, embeddedPath } from "./embedding";
import { ServicePrice } from "./ServicePrice";
import { useState } from "react";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarX,
  Check,
  ChevronRight,
  Clock3,
  Download,
} from "lucide-react";
import type { MovingBooking } from "./BookForm";
import { guestChange } from "./guestChange";
import { absolute, useData, useTask, useLiveChecks } from "./client";
import {
  active,
  awaitingChange,
  bookingPath,
  prefix,
  profilePath,
  type GuestBooking,
  type Listing,
  type Profile,
} from "./model";
import { calendarLinks, calendarBundle, type CalendarEntry } from "./ical";
import { iso, rangeLabel, clockRange, dayLabel, dateIn } from "./time";
import { pageAttributes, type PageAppearance } from "./appearance";
import { Booker } from "./Booker";
import { Avatar, Brand, CopyButton, ErrorLine, Loading, Modal, PageError, Toggle } from "./ui";

export function Directory({ username }: { username: string }) {
  const { data, error, refresh } = useData<
    Pick<Profile, "name" | "username" | "bio" | "avatarUrl"> &
      PageAppearance & {
        events: Listing[];
        team?: boolean;
        sequences?: {
          uid: string;
          title: string;
          slug: string;
          description: string | null;
          count: number;
          totalLengthMinutes: number;
        }[];
      }
  >("public/" + username);
  if (error) return <PageError error={error} reload={refresh} />;
  if (!data) return <Loading />;
  return (
    <main className="av-visitor" {...pageAttributes(data)}>
      <div className="av-directory">
        <Avatar name={data.name} url={data.avatarUrl} />
        <h1>{data.name}</h1>
        <p>{data.bio}</p>
        <a href={prefix + "/upcoming/" + username} className="av-btn">
          <CalendarDays />
          Upcoming events
        </a>
        <div className="av-stack">
          {data.events.map((e) => (
            <a key={e.id} className="av-surface" href={profilePath(username) + "/" + e.slug}>
              <div>
                <h2>{e.title}</h2>
                {e.description && <p>{e.description}</p>}
                <div className="av-line">
                  <Clock3 />
                  {[...new Set([e.lengthInMinutes, ...e.lengthInMinutesOptions])].join(" / ")} min
                </div>
              </div>
              <ChevronRight />
            </a>
          ))}
          {data.sequences?.map((sequence) => (
            <a
              key={sequence.uid}
              className="av-surface"
              href={profilePath(username) + "/" + sequence.slug}
            >
              <div>
                <h2>{sequence.title}</h2>
                {sequence.description && <p>{sequence.description}</p>}
                <div className="av-line">
                  <Clock3 />
                  {sequence.count} meetings · {sequence.totalLengthMinutes} min
                </div>
              </div>
              <ChevronRight />
            </a>
          ))}
          {!data.events.length && !data.sequences?.length && <p>No public booking links yet.</p>}
        </div>
      </div>
      <footer>
        <Brand />
      </footer>
    </main>
  );
}
function Reschedule({ existing, leave }: { existing: MovingBooking; leave: () => void }) {
  const { data, error, refresh } = useData<Listing>("guest/options", false, existing.receiptId);
  if (error)
    return (
      <main className="av-center">
        <div className="av-surface av-empty">
          <h1>Can’t load other times</h1>
          <ErrorLine>{error}</ErrorLine>
          <div className="av-actions">
            <button onClick={leave}>Return to booking</button>
            <button onClick={refresh}>Try again</button>
          </div>
        </div>
      </main>
    );
  return data ? <Booker info={data} existing={existing} leave={leave} /> : <Loading />;
}
function SeriesReceipt({ ids, zone, h24 }: { ids: string[]; zone: string; h24: boolean }) {
  const { data, error, refresh } = useData<CalendarEntry[]>("guest/series", false, ids.join(","));
  useLiveChecks(!!data, refresh, 30000);
  const confirmed = data?.filter((item) => item.status === "accepted") ?? [];
  return (
    <section className="av-stack av-series-receipt" aria-label="Meetings in this series">
      <strong>Meetings in this series</strong>
      {error ? (
        <>
          <ErrorLine>{error}</ErrorLine>
          <button type="button" onClick={refresh}>
            Check dates again
          </button>
        </>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <ol className="av-series-rows">
            {data.map((item, i) => (
              <li key={item.uid}>
                <a target="_blank" rel="noreferrer" href={bookingPath(ids[i]!)}>
                  <strong>{dayLabel(dateIn(item.start, zone), "compact")}</strong>
                  <small>{clockRange(item.start, item.end, zone, h24, "compact")}</small>
                </a>
                <small>
                  {
                    {
                      accepted: "Confirmed",
                      cancelled: "Cancelled",
                      pending: "Pending",
                      rejected: "Declined",
                    }[item.status]
                  }
                </small>
              </li>
            ))}
          </ol>
          {!!confirmed.length && (
            <a
              className="av-btn"
              download="anveio-series.ics"
              href={
                "data:text/calendar;charset=utf-8," + encodeURIComponent(calendarBundle(confirmed))
              }
            >
              <Download />
              All confirmed dates ({confirmed.length})
            </a>
          )}
        </>
      )}
    </section>
  );
}

export function Receipt({ uid, others }: { uid: string; others: string[] }) {
  const {
    data: b,
    error,
    refresh,
    stop,
    replace,
  } = useData<GuestBooking>("guest", false, uid, undefined, true);
  const [h24] = useGuestClock();
  const [notice, notify] = useState<{ version: number; message: string }>();
  const [moving, move] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [reason, update] = useState("");
  const [later, setLater] = useState(false);
  const task = useTask();
  useLiveChecks(
    !!b && (active(b) || awaitingChange(b, Date.now())) && !moving && !cancel && !task.pending,
    refresh,
    b?.status === "pending" ? 15000 : 30000,
  );
  if (error && !b) return <PageError error={error} reload={refresh} />;
  if (!b) return <Loading />;
  function leave() {
    move(false);
    setCancel(false);
    task.setError("");
    refresh();
  }
  function finish(
    result: Awaited<ReturnType<typeof guestChange>>,
    event: "cancelled" | "rescheduled",
  ) {
    replace(result.booking);
    move(false);
    setCancel(false);
    update("");
    setLater(false);
    if (result.outcome === "saved") {
      embedAction(event);
      notify(undefined);
    } else
      notify({
        version: result.booking.version,
        message:
          result.outcome === "changed"
            ? "Your booking changed while you were editing. Review the latest details."
            : "We checked your booking after the connection was interrupted. These are the latest details.",
      });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  if (moving)
    return (
      <Reschedule
        existing={{
          ...b,
          move: async (start, reschedulingReason, lengthInMinutes) => {
            finish(
              await guestChange(b, { start, reschedulingReason, lengthInMinutes }),
              "rescheduled",
            );
          },
        }}
        leave={leave}
      />
    );
  const open = active(b) && b.start > iso(Date.now());
  const waiting = awaitingChange(b, Date.now());
  const accepted = b.status === "accepted";
  const required = !waiting && b.cancellationReasonRequired;
  const links = calendarLinks({ ...b, title: b.calendarTitle });
  return (
    <main className="av-visitor" {...pageAttributes(b)}>
      <div className="av-surface av-result av-appointment">
        <span className="av-success">
          {accepted ? <Check /> : b.status === "pending" ? <CalendarClock /> : <CalendarX />}
        </span>
        <h1 aria-live="polite">
          {waiting
            ? "Please choose a new time"
            : accepted
              ? "You’re booked"
              : b.status === "pending"
                ? "Your request is pending"
                : b.status === "rejected"
                  ? "Request declined"
                  : "Booking cancelled"}
        </h1>
        {error ? (
          <div className="av-stack av-subgroup">
            <p role="alert">We couldn’t refresh this booking. These details may be out of date.</p>
            <button onClick={refresh}>Check again</button>
          </div>
        ) : (
          notice?.version === b.version && (
            <p className="av-subgroup" role="status">
              {notice.message}
            </p>
          )
        )}
        {open && (
          <p>
            {accepted
              ? "Save this private link to manage your meeting."
              : "The organizer will review your request. Check this page for updates."}{" "}
            No email was sent.
          </p>
        )}
        {waiting && b.changeRequest && (
          <div className="av-subgroup av-stack">
            <p>{b.organizerName} cancelled the original time and asked to reschedule.</p>
            {b.changeRequest.reason && <p className="av-description">{b.changeRequest.reason}</p>}
            <small>
              {b.disableRescheduling
                ? "Please contact the organizer to arrange another time."
                : "Pick a new time before " +
                  deadlineLabel(b.changeRequest.expiresAt, b.attendee.timeZone, h24) +
                  "."}
            </small>
          </div>
        )}
        <dl className="av-receipt">
          <dt>What</dt>
          <dd>
            <strong>{b.calendarTitle || b.title}</strong>
            <ServicePrice offer={b.discovery} />
          </dd>
          <dt>When</dt>
          <dd>
            {waiting && "Cancelled · "}
            {rangeLabel(b.start, b.end, b.attendee.timeZone, h24)}
            <small>
              {b.lengthInMinutes} min · {b.attendee.timeZone.replaceAll("_", " ")}
            </small>
          </dd>
          <dt>Who</dt>
          <dd>
            {b.hostNames.map((host, index) => (
              <div className="av-actions" key={index}>
                {host}
                <span className="av-badge">Host</span>
              </div>
            ))}
            <div className="av-actions">
              {b.attendee.name}
              <span className="av-badge">Guest</span>
            </div>
            <small>{b.attendee.email || b.attendee.phoneNumber}</small>
            {b.topic && <p>Topic · {b.topic}</p>}
            {!!b.guests.length && <p>Guests · {b.guests.join(", ")}</p>}
            {!!b.otherAttendees?.length && <p>Also attending · {b.otherAttendees.join(", ")}</p>}
          </dd>
          {b.location && !waiting && (
            <>
              <dt>Where</dt>
              <dd>
                {b.location.startsWith("https://") ? (
                  <a href={b.location} target="_blank" rel="noreferrer">
                    {b.location}
                  </a>
                ) : (
                  b.location
                )}
              </dd>
            </>
          )}
        </dl>
        {open && accepted && (
          <div className="av-actions av-add-calendar" role="group" aria-label="Add to calendar">
            <a className="av-btn" download="anveio.ics" href={links.ics}>
              <Download />
              Calendar file
            </a>
            <a className="av-btn" rel="noreferrer" target="_blank" href={links.google}>
              Google
            </a>
            <a className="av-btn" rel="noreferrer" target="_blank" href={links.outlook}>
              Outlook
            </a>
            <a className="av-btn" rel="noreferrer" target="_blank" href={links.office}>
              Office 365
            </a>
          </div>
        )}
        {!!b.seriesId && others.length > 0 && (
          <SeriesReceipt
            key={b.version}
            ids={[uid, ...others]}
            zone={b.attendee.timeZone}
            h24={h24}
          />
        )}
        {b.bookAgain && (
          <a className="av-btn primary" href={embeddedPath(b.bookAgain)}>
            Book a new time
          </a>
        )}
        {(open || waiting || (active(b) && !b.disableRescheduling)) && (
          <>
            <small>Anyone with this private link can view the booking.</small>
            {b.rescheduleBefore && (
              <small>
                {b.disableRescheduling
                  ? "The rescheduling cutoff has passed."
                  : "Reschedule by " + deadlineLabel(b.rescheduleBefore, b.attendee.timeZone, h24)}
              </small>
            )}
            <div className="av-actions">
              <CopyButton
                text={absolute(bookingPath([uid, ...others].join(",")))}
                label="Copy booking link"
              />
              {!b.disableRescheduling && (
                <button
                  onClick={() => {
                    stop();
                    move(true);
                  }}
                >
                  <CalendarCheck />
                  {waiting ? "Choose another time" : "Reschedule"}
                </button>
              )}
              {(waiting || (open && !b.disableCancelling)) && (
                <button
                  className="quiet danger"
                  onClick={() => {
                    stop();
                    task.setError("");
                    setCancel(true);
                  }}
                >
                  {waiting ? "Keep cancelled" : "Cancel booking"}
                </button>
              )}
              {!accepted && <button onClick={refresh}>Check status</button>}
            </div>
          </>
        )}
      </div>
      <footer>
        <Brand />
      </footer>
      {cancel && (
        <Modal
          title={waiting ? "Close the request?" : "Cancel booking?"}
          close={() => {
            if (!task.pending) leave();
          }}
        >
          <div className="av-stack">
            <p>
              {b.title} · {rangeLabel(b.start, b.end, b.attendee.timeZone, h24)}
            </p>
            <label>
              Reason {required ? <span className="required">*</span> : <small>Optional</small>}
              <textarea
                required={required}
                maxLength={2000}
                value={reason}
                onChange={(e) => update(e.target.value)}
              />
            </label>
            {!waiting && b.seriesId && (
              <Toggle
                label="Also cancel later meetings in this series"
                checked={later}
                onChange={setLater}
              />
            )}
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-actions end">
              <button disabled={task.pending} onClick={leave}>
                {waiting ? "Back" : "Keep booking"}
              </button>
              <button
                className="danger"
                disabled={task.pending || (required && !reason.trim())}
                onClick={() =>
                  task.run(async () => {
                    finish(
                      await guestChange(b, {
                        cancellationReason: reason,
                        cancelSubsequentBookings: !waiting && later,
                      }),
                      "cancelled",
                    );
                  })
                }
              >
                {waiting ? "Yes, keep cancelled" : "Yes, cancel"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
