import { GuestTime } from "./GuestTime";
import { useOwner24HourTime } from "./ownerClock";
import { useLocation } from "@tanstack/react-router";
import { useState, useRef, useEffect } from "react";
import { CalendarCheck, Clock3, CalendarX, ChevronDown, RefreshCw, Hourglass } from "lucide-react";
import { prefix, privatePath } from "./model";
import { absolute, local, useData, useLiveChecks } from "./client";
import { endOf, rangeLabel, validZone } from "./time";
import { deadlineLabel } from "./deadline";
import { CalendarCompose } from "./CalendarCompose";
import { LinkCodeButton } from "./LinkCode";
import { EmailCard } from "./EmailPicker";
import { explanation } from "./InvitePreview";
import type { InviteStatus } from "./restrictions";
import { CopyButton, OpenLink, Loading, PageError, Zone, TimeFormat } from "./ui";

const titles = {
  accepted: "Meeting confirmed",
  pending: "Approval needed",
  cancelled: "Booking cancelled",
  rejected: "Request declined",
  used: "Invitation closed",
  expired: "Invitation expired",
  paused: "Invitation paused",
  reschedule: "New time requested",
};
export function InviteResult({ id }: { id: string }) {
  const saved = useLocation({ select: (location) => location.state.savedInvite });
  const matching = saved?.id === id;
  const updated = matching && saved.updated;
  const { data, error, refresh } = useData<InviteStatus>(
    "invites/" + encodeURIComponent(id) + "/status",
    true,
  );
  const preferred = useOwner24HourTime();
  const [h24, format] = useState(matching ? saved.h24 : preferred);
  const [preview, choose] = useState(
    matching && saved.comparison && validZone(saved.comparison) ? saved.comparison : "",
  );
  useLiveChecks(
    !data || !["used", "cancelled", "rejected", "expired"].includes(data.state),
    refresh,
    15000,
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const ready = !!data;
  useEffect(() => {
    // Give keyboard users an anchor after a save or direct status visit.
    // A live refresh must not take focus from the share controls.
    if (ready && document.activeElement === document.body) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [ready]);
  if (error) return <PageError error={error} reload={refresh} />;
  if (!data) return <Loading />;
  const { state, booking, options, timeZone, lengthInMinutes: duration } = data;
  const open = state === "open";
  const starts = options.filter((o) => o.available).map((o) => o.start);
  const waiting = options.some((o) => !o.available && o.restrictions.includes("HOLD"));
  const share = open && starts.length > 0;
  const zone = data.fixedZone ? timeZone : preview || timeZone;
  const zoneChanged = zone !== timeZone;
  const url = absolute(privatePath(id));
  const cutoff = data.deadline;
  const by = cutoff ? "Accept by " + deadlineLabel(cutoff, zone, h24) : "";
  const range = (t: string) => rangeLabel(t, endOf(t, duration), zone, h24);
  const heading =
    state !== "open"
      ? titles[state]
      : !share
        ? waiting
          ? "Time on hold"
          : "No times available"
        : updated
          ? "Invitation updated"
          : "Your link is ready";
  const Icon =
    share || state === "accepted"
      ? CalendarCheck
      : waiting || state === "pending" || state === "reschedule"
        ? Hourglass
        : CalendarX;
  return (
    <section className="av-result av-surface av-invitation" aria-label="Invitation status">
      <span className="av-success">
        <Icon />
      </span>
      <div aria-live="polite" aria-atomic>
        <h1 ref={headingRef} tabIndex={-1}>
          {heading}
        </h1>
        <p>
          {data.title} · {duration} min
        </p>
      </div>
      {!!data.alternatives?.length && (
        <div className="av-template-note">
          <strong>A guest suggested other times.</strong>
          <a className="av-btn" href={prefix + "/edit/" + id}>
            Review suggestions
          </a>
        </div>
      )}
      {share && (
        <div className="av-copy">
          <input
            aria-label="Invitation link"
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <CopyButton text={url} />
          <LinkCodeButton target={{ invitation: id }} compact />
        </div>
      )}
      {share && local() && <small>This local link works on this computer only.</small>}
      {booking && (
        <>
          <div className="av-stack">
            <strong>{booking.name}</strong>
            <div className="av-line">
              <Clock3 />
              {rangeLabel(booking.start, booking.end, timeZone, h24)}
            </div>
            <GuestTime meeting={booking} guest={booking.guestTimeZone} host={timeZone} h24={h24} />
          </div>
          <p>
            {state === "reschedule"
              ? "The previous time was released. Your guest can choose another time from their receipt."
              : state === "pending"
                ? "Review this request to confirm or decline the meeting."
                : "The one-off link is closed."}
          </p>
        </>
      )}
      {booking && state === "accepted" && Date.parse(booking.end) > Date.now() && (
        <CalendarCompose
          key={booking.uid + booking.start}
          start={booking.start}
          end={booking.end}
          zone={timeZone}
        />
      )}
      {open && (
        <>
          <div className="av-stack">
            <div className="av-row">
              <Zone value={zone} choose={choose} locked={data.fixedZone} />
              <TimeFormat h24={h24} set={format} />
            </div>
            {options.map((o) => (
              <div key={o.start} className="av-line">
                <Clock3 />
                <div>
                  <span className={o.available ? undefined : "av-unavailable"}>
                    {range(o.start)}
                  </span>
                  {zoneChanged && (
                    <small>
                      {rangeLabel(o.start, endOf(o.start, duration), timeZone, h24)} · Your time
                    </small>
                  )}
                  {!o.available && <small>{explanation(o)}</small>}
                </div>
              </div>
            ))}
          </div>
          {waiting && (
            <p>
              A guest is holding a time while they fill out the form. You’ll see their choice here
              once they confirm.
            </p>
          )}
          {!share && !waiting && <p>Update the choices before sharing this invitation.</p>}
          {by && <small>{by}</small>}
        </>
      )}
      {share && (
        <>
          <p>
            Only one time can be accepted.{" "}
            {data.holdOptions &&
              "Other Anveio links can’t book these options while this invite is open. "}
            No invitations were sent.
          </p>
          <div className="av-actions">
            <CopyButton
              label="Copy message"
              text={[
                data.title + " · " + duration + " min",
                "",
                "Please choose one of these times (" + zone.replaceAll("_", " ") + ").",
                ...starts.map((t) => "• " + range(t)),
                ...(by ? ["", by] : []),
                "",
                url,
              ].join("\n")}
            />
            <OpenLink href={url} label="Open invite" />
            <a className="av-btn primary" href={prefix + "/links"}>
              Done
            </a>
          </div>
          <details className="av-email-detail">
            <summary>
              Copy time options for email <ChevronDown />
            </summary>
            <EmailCard
              input={{ title: data.title, duration, url, starts, h24, zone, limited: true, cutoff }}
            />
          </details>
        </>
      )}
      {state === "paused" && <p>Resume this invitation from Links before sharing it.</p>}
      {state === "expired" && (
        <p>This link no longer accepts bookings. Edit the invitation to offer new times.</p>
      )}
      <div className="av-actions">
        {booking && (
          <a className="av-btn primary" href={prefix + "/bookings?uid=" + booking.uid}>
            {state === "pending" ? "Review request" : "View booking"}
          </a>
        )}
        {(open || state === "paused" || state === "expired") && (
          <a className="av-btn quiet" href={prefix + "/edit/" + id}>
            Edit invite
          </a>
        )}
        {data.canReuse && (
          <a className="av-btn quiet" href={prefix + "?template=" + id}>
            Use as template
          </a>
        )}
        {!share && (
          <a className="av-btn" href={prefix + "/links"}>
            All links
          </a>
        )}
        <button className="av-btn quiet" type="button" onClick={refresh}>
          <RefreshCw />
          Check status
        </button>
      </div>
    </section>
  );
}
