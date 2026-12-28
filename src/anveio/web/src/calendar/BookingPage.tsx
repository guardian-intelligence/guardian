import { GuestTime } from "./GuestTime";
import { useOwner24HourTime } from "./ownerClock";
import { hostDetail, placeNames } from "./meetingPlaces";
import { GuestUpdate } from "./GuestUpdate";
import { ReplacementDialog } from "./ReplacementDialog";
import { CalendarCompose } from "./CalendarCompose";
import { Proposals } from "./Proposals";
import { OpenInvitations } from "./OpenInvitations";
import { AddGuests, Attendance, ChangePending } from "./GuestManagement";
import { ServicePrice } from "./ServicePrice";
import { SeatReview } from "./SeatReview";
import { HostControls, PrivateHistory } from "./HostControls";
import { useViews } from "./SavedViews";
import { OrganizerTags, TagBadges, allTags } from "./OrganizerTags";
import { useBookingCalendar } from "./BookingCalendar";
import { BookingFilters } from "./BookingFilters";
import type { BookingIndex, BookingList, BookingSearch, BookingExport } from "./bookingViews";
import { useEffect, useState } from "react";
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronRight,
  Clock3,
  Download,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { absolute, manage, RequestError, useData, useTask } from "./client";
import { hostReminder, calendarTitle } from "./inviteText";
import { hostLinks } from "./hostCalendar";
import {
  active,
  awaitingChange,
  canRequestChange,
  reasonRequired,
  bookingPath,
  prefix,
  type Booking,
  type HomeView,
  type AppointmentView,
  type BookingContext,
} from "./model";
import { dateIn, iso, rangeLabel } from "./time";
import { Avatar, CopyButton, ErrorLine, Modal, OpenLink, Title, Toggle, Loading } from "./ui";

type Props = { data: BookingIndex; refresh: () => void };
type DetailProps = { data: BookingContext; refresh: () => void; close: () => void };
export function Appointment({
  data,
  refresh,
  close,
}: Omit<DetailProps, "data"> & { data: AppointmentView }) {
  return (
    <>
      <Title heading="Bookings" sub="Meeting details">
        <button type="button" onClick={close}>
          All bookings
        </button>
      </Title>
      <Detail key={data.booking.uid} b={data.booking} data={data} refresh={refresh} close={close} />
    </>
  );
}
function Detail({ b, data, close, refresh }: { b: Booking } & DetailProps) {
  const h24 = useOwner24HourTime();
  const [draft, editNote] = useState<{ base: string; text: string }>();
  const note = draft?.text ?? b.privateNote;
  const conflicting = draft && draft.base !== b.privateNote && note !== b.privateNote;
  const [update, setUpdate] = useState<Booking | null>(null);
  const [replacing, setReplacing] = useState<Booking | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [place, setPlace] = useState(b.location);
  const [review, openReview] = useState<{ name: string; version: number }>();
  const action = review?.name ?? "";
  const stale = review && review.version !== b.version;
  const [later, setLater] = useState(false);
  const task = useTask();
  const zone = data.profile.timeZone;
  function setAction(name: string) {
    setReason("");
    setLater(false);
    task.setError("");
    openReview(name ? { name, version: b.version } : undefined);
  }
  const ownerAction = (op: string, body: unknown) =>
    task.run(async () => {
      // A refresh from another tab must not authorize an earlier decision
      // against a newer version. Keep the version that opened the review.
      const version =
        op === "location" && editing !== null
          ? editing
          : review && (op === review.name || (review.name === "withdraw" && op === "cancel"))
            ? review.version
            : b.version;
      try {
        await manage(
          "bookings/" + b.uid + "/" + op,
          body,
          op === "location" ? "PATCH" : "POST",
          version,
        );
      } catch (e) {
        if (e instanceof RequestError && e.status === 412) refresh();
        throw e;
      }
      if (op === "note") editNote(undefined);
      else {
        setAction("");
        setEditing(null);
      }
      refresh();
    });
  const open = b.start > iso(Date.now()) && active(b);
  const event = data.events.find((e) => e.id === b.eventTypeId);
  const waiting = awaitingChange(b, Date.now());
  const ask = action === "request-reschedule";
  const withdraw = action === "withdraw";
  const required = action === "cancel" && reasonRequired(event, true);
  const pastMove =
    active(b) &&
    b.start <= iso(Date.now()) &&
    event?.enabled &&
    event.allowReschedulingPastBookings;
  if (update)
    return (
      <GuestUpdate original={update} current={b} close={() => setUpdate(null)} refresh={refresh} />
    );
  if (replacing && event?.options)
    return (
      <ReplacementDialog
        original={replacing}
        current={b}
        event={event}
        zone={zone}
        close={() => setReplacing(null)}
        refresh={refresh}
      />
    );
  if (editing !== null) {
    const options = (event?.locations ?? []).filter((p) => hostDetail(p));
    const back = () => {
      if (!task.pending) {
        task.setError("");
        setEditing(null);
      }
    };
    const changed = editing !== b.version || !open;
    const disabled = changed || task.pending || place.trim() === b.location;
    return (
      <Modal key="place" title="Edit location" close={back}>
        <form
          className="av-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!disabled) void ownerAction("location", { location: place });
          }}
        >
          <div>
            <strong>{b.title}</strong>
            <p>{rangeLabel(b.start, b.end, zone, h24)}</p>
          </div>
          {options.length > 0 && (
            <div className="av-stack">
              <strong>From this link</strong>
              <div className="av-actions">
                {options.map((option, i) => (
                  <button
                    key={i}
                    type="button"
                    disabled={task.pending}
                    aria-pressed={hostDetail(option) === place.trim()}
                    onClick={() => setPlace(hostDetail(option))}
                  >
                    {hostDetail(option) === place.trim() && <Check />}
                    {option.label ||
                      ("public" in option && option.public
                        ? hostDetail(option)
                        : placeNames[option.type])}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label>
            Location
            <input
              value={place}
              disabled={task.pending}
              autoFocus
              maxLength={250}
              autoComplete="off"
              placeholder="Address, meeting link or phone"
              onChange={(e) => setPlace(e.target.value)}
            />
          </label>
          <p>
            {b.sessionUid ? "This changes the location for everyone at this time. " : ""}
            {b.status === "accepted"
              ? "The private booking page will show the new location."
              : "Guests see the new location after confirmation."}{" "}
            No email will be sent.
          </p>
          <ErrorLine>
            {changed ? "This booking changed. Go back and review it before editing." : task.error}
          </ErrorLine>
          <div className="av-actions end">
            <button type="button" disabled={task.pending} onClick={back}>
              Back
            </button>
            <button className="primary" type="submit" disabled={disabled}>
              {task.pending ? "Saving…" : place.trim() ? "Save location" : "Remove location"}
            </button>
          </div>
        </form>
      </Modal>
    );
  }
  return (
    <Modal title={b.title} close={close}>
      <div className="av-stack">
        <div className="av-line">
          <CalendarDays />
          {rangeLabel(b.start, b.end, zone, h24)}
        </div>
        <GuestTime meeting={b} guest={b.attendee.timeZone} host={zone} h24={h24} />
        <div className="av-line">
          <Avatar name={b.attendee.name} />
          <div>
            <strong>{b.attendee.name}</strong>
            <p>
              {[
                b.attendee.email,
                b.attendee.phoneNumber,
                b.attendee.timeZone === zone ? zone : undefined,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <p>
          Hosted by {b.hostNames.join(", ")} · {b.status}
        </p>
        <OrganizerTags
          item={b}
          options={allTags(data.events)}
          path={"bookings/" + b.uid + "/tags"}
          refresh={refresh}
        />
        {b.calendarPolicy?.customName && <p>Calendar title · {calendarTitle(b, "host")}</p>}
        {hostReminder(b) && (
          <div className="av-subgroup">
            <strong>Private calendar note</strong>
            <p className="av-description">{hostReminder(b)}</p>
          </div>
        )}
        <ServicePrice offer={b.discovery} />
        {b.sequenceBooking && (
          <span className="av-badge">
            {b.sequenceBooking.title} · Meeting {b.sequenceBooking.position + 1} of{" "}
            {b.sequenceBooking.size}
          </span>
        )}
        {!!b.guests.length && <p>Guests · {b.guests.join(", ")}</p>}
        {waiting && !withdraw && (
          <ChangePending
            b={b}
            notice={event?.minimumBookingNotice ?? 0}
            pending={task.pending}
            withdraw={() => setAction("withdraw")}
          />
        )}
        {b.changeRequest && !waiting && <p>The reschedule request expired.</p>}
        {b.topic && <p>Topic · {b.topic}</p>}
        {b.notes && <p className="av-description">{b.notes}</p>}
        {Object.entries(b.bookingFieldsResponses).map(([key, value]) => (
          <div key={key}>
            <strong>
              {data.events
                .find((e) => e.id === b.eventTypeId)
                ?.bookingFields.find((f) => f.slug === key)?.label ?? key}
            </strong>
            <p>{String(value)}</p>
          </div>
        ))}
        {b.seatUid && <SeatReview b={b} data={data} refresh={refresh} />}
        <div className="av-row">
          <span className="av-line">{b.location || "No location set"}</span>
          {open && !action && (
            <button
              disabled={task.pending}
              onClick={() => {
                task.setError("");
                setPlace(b.location);
                setEditing(b.version);
              }}
            >
              Edit location
            </button>
          )}
        </div>
        <div className="av-actions">
          {!waiting &&
            !action &&
            !b.seatUid &&
            !b.teamId &&
            !b.seriesId &&
            !b.sequenceBooking &&
            (open || !active(b)) && (
              <button type="button" onClick={() => setUpdate(b)}>
                Guest update
              </button>
            )}
          {open && !action && !b.seatUid && b.status === "pending" && (
            <>
              <button className="primary" onClick={() => ownerAction("confirm", {})}>
                <Check />
                Confirm
              </button>
              <button onClick={() => setAction("decline")}>
                <X />
                Decline
              </button>
            </>
          )}
          {open && b.status === "accepted" && (
            <a className="av-btn" href={hostLinks(data, b).ics} download="anveio.ics">
              <Download />
              Calendar file
            </a>
          )}
          {open && (
            <>
              {open && !action && canRequestChange(b, event, Date.now()) && (
                <button
                  onClick={() => {
                    setReason("");
                    if (event?.options) setReplacing(b);
                    else setAction("request-reschedule");
                  }}
                >
                  Request reschedule
                </button>
              )}
              {open && !action && event?.allowGuests && !b.seatUid && b.guests.length < 30 && (
                <button onClick={() => setAction("guests")}>Add guests</button>
              )}
              <OpenLink label="Guest view" href={bookingPath(b.receiptId)} />
              <CopyButton label="Copy booking link" text={absolute(bookingPath(b.receiptId))} />
              {!action && (
                <button className="danger" onClick={() => setAction("cancel")}>
                  {b.seatUid ? "Cancel this seat" : "Cancel"}
                </button>
              )}
            </>
          )}
          {event && !event.options && (
            <a className="av-btn" href={prefix + "/edit/" + event.id}>
              Edit link
            </a>
          )}
        </div>
        {open && b.status === "accepted" && (
          <CalendarCompose
            key={b.uid + "/" + b.version}
            start={b.start}
            end={b.end}
            zone={zone}
            details={
              b.calendarPolicy?.hideCalendarEventDetails
                ? undefined
                : { title: b.title, location: b.location }
            }
          />
        )}
        {b.start <= iso(Date.now()) && b.status === "accepted" && (
          <Attendance
            key={b.version}
            b={b}
            pending={task.pending}
            save={(body) => ownerAction("mark-absent", body)}
          />
        )}

        {(open || pastMove) && !action && <HostControls data={data} b={b} refresh={refresh} />}
        {stale ? (
          <div className="av-subgroup av-stack">
            <ErrorLine>This booking changed. Review the new details before continuing.</ErrorLine>
            <button onClick={() => setAction("")}>Review latest booking</button>
          </div>
        ) : action === "guests" ? (
          <AddGuests
            b={b}
            back={() => setAction("")}
            pending={task.pending}
            add={(body) => ownerAction("guests", body)}
          />
        ) : (
          action && (
            <div className="av-stack av-subgroup">
              {ask && (
                <>
                  <strong>Cancel this time and ask for a new one?</strong>
                  <p>
                    The original time will be released immediately. {b.attendee.name} will have 30
                    days to choose another available time. You’ll get a private message to copy. No
                    email will be sent.
                  </p>
                </>
              )}
              {withdraw ? (
                <p>Close the request? The previous time will stay cancelled.</p>
              ) : (
                <label>
                  {ask ? "Message for the attendee" : "Reason"}
                  {required && <span className="required"> *</span>}
                  <textarea
                    required={required}
                    value={reason}
                    maxLength={500}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              )}
              {b.seriesId && action === "cancel" && (
                <Toggle label="Also cancel later meetings" checked={later} onChange={setLater} />
              )}
              <div className="av-actions end">
                <button onClick={() => setAction("")}>Back</button>
                <button
                  className="danger"
                  disabled={task.pending || (required && !reason.trim())}
                  onClick={() =>
                    ownerAction(withdraw ? "cancel" : action, {
                      cancellationReason: withdraw ? "" : reason,
                      reason,
                      cancelSubsequentBookings: later,
                    })
                  }
                >
                  {ask
                    ? "Release time and prepare request"
                    : withdraw
                      ? "Close request"
                      : action === "cancel"
                        ? "Cancel booking"
                        : "Decline request"}
                </button>
              </div>
            </div>
          )
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <label>
          Private note
          <textarea
            value={note}
            disabled={task.pending}
            maxLength={2000}
            onChange={(e) => {
              const text = e.target.value;
              editNote(
                text === b.privateNote ? undefined : { text, base: draft?.base ?? b.privateNote },
              );
            }}
          />
        </label>
        {conflicting && (
          <div className="av-subgroup av-stack">
            <ErrorLine>The saved note changed while you were editing.</ErrorLine>
            <small>Latest saved note</small>
            <p className="av-description">{b.privateNote || "No note"}</p>
            <div className="av-actions">
              <button
                onClick={() => {
                  editNote(undefined);
                  task.setError("");
                }}
              >
                Use saved note
              </button>
              <button
                onClick={() => {
                  editNote({ base: b.privateNote, text: note });
                  task.setError("");
                }}
              >
                Keep my edit
              </button>
            </div>
          </div>
        )}
        {note !== b.privateNote && (
          <button
            className="start"
            disabled={task.pending || !!conflicting}
            onClick={() => ownerAction("note", { note })}
          >
            Save note
          </button>
        )}
        <PrivateHistory b={b} />
      </div>
    </Modal>
  );
}
export function HomePage({ data }: { data: HomeView }) {
  const h24 = useOwner24HourTime();
  const rows = data.next;
  return (
    <>
      <Title heading="Home" sub={"Your schedule in " + data.profile.timeZone.replaceAll("_", " ")}>
        <a className="av-btn primary" href={prefix}>
          <Plus />
          One-off invite
        </a>
      </Title>
      <div className="av-stack">
        <div className="av-stats">
          {[
            ["Today", data.today, "/bookings?view=calendar&span=Day"],
            ["Upcoming", data.upcoming, "/bookings?category=Upcoming"],
            ["Needs approval", data.requests, "/bookings?category=Pending"],
            ["Booking links", data.links, "/links"],
          ].map(([name, n, path]) => (
            <a key={name} className="av-surface av-home-stat" href={prefix + path}>
              <small>{name}</small>
              <strong>{n}</strong>
              <ChevronRight aria-hidden="true" />
            </a>
          ))}
        </div>
        <div className="av-row">
          <h2>Up next</h2>
          <a className="av-btn quiet" href={prefix + "/bookings"}>
            All bookings
            <ChevronRight />
          </a>
        </div>
        {rows.length ? (
          <div className="av-surface av-rows">
            {rows.map((b) => (
              <a
                key={b.uid}
                className="av-item av-up-next"
                href={prefix + "/bookings?uid=" + b.uid}
              >
                <div>
                  <strong>
                    {b.title} · {b.name}
                  </strong>
                  <p>{rangeLabel(b.start, b.end, data.profile.timeZone, h24)}</p>
                  <GuestTime
                    meeting={b}
                    guest={b.guestTimeZone}
                    host={data.profile.timeZone}
                    h24={h24}
                  />
                </div>
                <ChevronRight />
              </a>
            ))}
          </div>
        ) : (
          <div className="av-surface av-empty">
            <CalendarPlus />
            <h2>No upcoming bookings</h2>
            <p>Share a one-off invite or a reusable booking page.</p>
            <div className="av-actions">
              <a className="av-btn" href={prefix + "/links"}>
                View links
              </a>
              <a className="av-btn" href={prefix + "/availability"}>
                Set availability
              </a>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
export function Bookings({ data, refresh }: Props) {
  const h24 = useOwner24HourTime();
  const { options, update, buttons, bar, modal, page, move } = useViews({ data, refresh });
  const [id, select] = useState("");
  const detail = useData<AppointmentView>(
    id ? "workspace?view=appointment&uid=" + encodeURIComponent(id) : "",
    true,
    undefined,
    undefined,
    true,
    data,
  );
  const zone = data.profile.timeZone;
  const calendar = useBookingCalendar({ data, select, refresh });
  const [term, search] = useState(options.searchTerm);
  useEffect(() => {
    const timer = setTimeout(() => search(options.searchTerm), 150);
    return () => clearTimeout(timer);
  }, [options.searchTerm]);
  const typing = !!options.searchTerm && term !== options.searchTerm;
  const query: BookingSearch = calendar.query ?? { view: "list", ...options, page: page + 1 };
  const list = useData<BookingList>(
    !calendar.query && !typing ? { path: "workspace/bookings", body: query } : "",
    true,
    undefined,
    undefined,
    true,
    data,
  );
  const visible = options.columnVisibility;
  const pages = list.data ? Math.ceil(list.data.total / list.data.pageSize) : 0;
  const index = (list.data?.page ?? 1) - 1;
  const ready = calendar.query ? calendar.ready : !!list.data && !list.error;
  const download = useTask();
  function exportFile() {
    void download.run(async () => {
      const file = await manage<BookingExport>("workspace/bookings", { ...query, download: true });
      const href = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = "anveio-bookings.csv";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    });
  }
  return (
    <>
      <Title heading="Bookings" sub="Review meeting requests and manage your schedule.">
        {!calendar.content && buttons}
        {calendar.switcher}
        <button className="av-icon" aria-label="Refresh bookings" onClick={refresh}>
          <RefreshCw />
        </button>
        <button type="button" onClick={exportFile} disabled={!ready || download.pending}>
          <Download />
          {download.pending ? "Preparing CSV…" : "Export CSV"}
        </button>
      </Title>
      <div className="av-stack">
        <ErrorLine>{download.error}</ErrorLine>
        {calendar.content ?? (
          <>
            <Proposals data={data} refresh={refresh} show={select} />
            <OpenInvitations data={data} refresh={refresh} />
            <BookingFilters
              data={{
                ...data,
                events: [
                  ...data.events,
                  ...(list.data?.selectedLinks ?? []).filter(
                    (e) => !data.events.some((row) => row.id === e.id),
                  ),
                ],
              }}
              options={options}
              update={update}
            />
            {bar}
            {modal}
            {list.error && (
              <div className="av-actions">
                <ErrorLine>{list.error}</ErrorLine>
                <button onClick={list.refresh}>Retry</button>
              </div>
            )}
            {!list.data ? (
              list.error ? null : (
                <Loading />
              )
            ) : !list.data.bookings.length ? (
              <div className="av-surface av-empty">
                <CalendarDays />
                <h2>No bookings here</h2>
                <p>Bookings that match these filters will appear here.</p>
              </div>
            ) : (
              <div className="av-surface av-rows">
                {list.data.bookings.map((row) => (
                  <button className="av-item" key={row.uid} onClick={() => select(row.uid)}>
                    <div className="av-item-body">
                      <strong>
                        {row.title} · {row.name}
                      </strong>
                      <div className="av-line">
                        <Clock3 />
                        {rangeLabel(row.start, row.end, zone, h24)}
                        {visible.lengthInMinutes && " · " + row.lengthInMinutes + " min"}
                      </div>
                      <GuestTime meeting={row} guest={row.guestTimeZone} host={zone} h24={h24} />
                      {visible.attendeeEmail && <small>{row.contact}</small>}
                      <TagBadges tags={row.tags} />
                      {visible.uid && <small>Booking UID · {row.uid}</small>}
                      {visible.createdAt && <small>Created · {dateIn(row.createdAt, zone)}</small>}
                      {visible.updatedAt && <small>Updated · {dateIn(row.updatedAt, zone)}</small>}
                      {visible.hosts && <small>{row.hostNames?.join(", ")}</small>}
                      {visible.location && row.location && <small>{row.location}</small>}
                    </div>
                    <div className="av-actions">
                      <span className="av-badge">
                        {row.absent
                          ? "No-show"
                          : row.status === "cancelled" &&
                              row.rescheduleUntil &&
                              Date.parse(row.rescheduleUntil) > Date.now()
                            ? "Reschedule requested"
                            : row.status}
                      </span>
                      <ChevronRight />
                    </div>
                  </button>
                ))}
              </div>
            )}
            {pages > 1 && (
              <div className="av-actions end">
                <button disabled={!index} onClick={() => move(index - 1)}>
                  Previous
                </button>
                <span>
                  Page {index + 1} of {pages}
                </span>
                <button disabled={index === pages - 1} onClick={() => move(index + 1)}>
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {id &&
        (detail.data ? (
          <Detail
            key={id}
            b={detail.data.booking}
            data={detail.data}
            refresh={refresh}
            close={() => select("")}
          />
        ) : (
          <Modal title="Meeting details" close={() => select("")}>
            {detail.error ? (
              <div className="av-stack">
                <ErrorLine>{detail.error}</ErrorLine>
                <button onClick={detail.refresh}>Retry</button>
              </div>
            ) : (
              <Loading />
            )}
          </Modal>
        ))}
    </>
  );
}
