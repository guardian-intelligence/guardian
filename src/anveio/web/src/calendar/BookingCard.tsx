import { MeetingDescription } from "./MeetingDescription";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CalendarDays, ChevronRight, Clock3, Globe2, MapPin, Repeat2, Users } from "lucide-react";
import { deadlineLabel } from "./deadline";
import { ServicePrice } from "./ServicePrice";
import { type Listing, type Slot, profilePath } from "./model";
import { flagText, type LocalFlag } from "./localComparison";
import { clock, dayLabel, instants, rangeLabel, wall } from "./time";
import { Avatar, Segments, Zone } from "./ui";

// Presentational components shared with the organizer's non-submitting
// preview. These have no knowledge of holds, receipts or API endpoints.
type Details = Pick<
  Listing,
  | "username"
  | "oneOff"
  | "organizerName"
  | "avatarUrl"
  | "title"
  | "description"
  | "descriptionBlocks"
  | "location"
  | "mode"
  | "bookBy"
  | "confirmationPolicy"
  | "discovery"
  | "recurrence"
  | "lockTimeZoneToggleOnBookingPage"
>;
type SummaryProps = {
  info: Details;
  zone: string;
  h24: boolean;
  choice: Slot | undefined;
  duration: number;
  changeZone: (zone: string) => void;
  existing?: boolean;
  required?: number;
  picks?: Slot[];
  durations?: number[];
  resize?: (value: number) => void;
  preview?: boolean;
  children?: ReactNode;
};
export function MeetingSummary({
  info,
  zone,
  h24,
  choice,
  duration,
  changeZone,
  existing,
  required = 0,
  picks = [],
  durations,
  resize,
  preview,
  children,
}: SummaryProps) {
  const locked = info.lockTimeZoneToggleOnBookingPage;
  return (
    <aside className="av-summary">
      <Avatar name={info.organizerName} url={info.avatarUrl} />
      {info.username && !info.oneOff ? (
        <a href={profilePath(info.username)}>{info.organizerName}</a>
      ) : (
        <span>{info.organizerName}</span>
      )}
      {preview ? (
        <h3 tabIndex={-1} className="av-preview-title">
          {info.title}
        </h3>
      ) : (
        <h1>{info.title}</h1>
      )}
      <ServicePrice offer={info.discovery} />
      <MeetingDescription value={info} preview={preview} />
      {choice &&
        (required ? picks : [choice]).map((t) => (
          <div className="av-line" key={t.start}>
            <CalendarDays />
            {rangeLabel(t.start, t.end, zone, h24)}
          </div>
        ))}
      {!choice && durations && durations.length > 1 && resize ? (
        <Segments
          label="Duration"
          value={String(duration)}
          values={durations.map((n) => [String(n), n + "m"] as const)}
          choose={(v) => resize(Number(v))}
        />
      ) : (
        <div className="av-line">
          <Clock3 />
          {duration} min
        </div>
      )}
      {info.location && (
        <div className="av-line">
          <MapPin />
          {info.location}
        </div>
      )}
      {info.mode !== "personal" && (
        <div className="av-line">
          <Users />
          {info.mode === "roundRobin" ? "One available team member" : "All hosts"}
        </div>
      )}
      {info.recurrence && (
        <div className="av-line">
          <Repeat2 />
          {info.recurrence.interval === 1
            ? info.recurrence.frequency
            : "Every " +
              info.recurrence.interval +
              " " +
              ({ weekly: "weeks", monthly: "months", yearly: "years" } as const)[
                info.recurrence.frequency
              ]}{" "}
          · up to {info.recurrence.occurrences} times
        </div>
      )}
      {(choice && (locked || existing)) || (children && locked) ? (
        <div className="av-line">
          <Globe2 />
          {zone.replaceAll("_", " ")}
        </div>
      ) : (
        <Zone value={zone} locked={locked} choose={changeZone} />
      )}
      {info.bookBy && !existing && !choice && (
        <small>Accept by {deadlineLabel(info.bookBy, zone, h24)}</small>
      )}
      {required ? (
        <p>
          Propose {required} {required === 1 ? "time" : "times"}. The organizer will choose one to
          confirm.
        </p>
      ) : (
        info.confirmationPolicy && <p>Requires host approval</p>
      )}
      {children}
    </aside>
  );
}
// TimeGrid reads disabled/aria-pressed and injects a roving tab stop and
// focus handler. Keep these as native button props all the way to the DOM.
type ChoiceProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "tabIndex" | "onFocus" | "aria-pressed" | "disabled"
> & {
  slot: Slot;
  zone: string;
  h24: boolean;
  oneOff: boolean;
  showDay: boolean;
  select: () => void;
  repeated?: Set<string>;
  comparison?: LocalFlag;
};
export function SlotChoice({
  slot: t,
  zone,
  h24,
  oneOff,
  showDay,
  select,
  repeated,
  comparison,
  ...button
}: ChoiceProps) {
  const { date, time } = wall(t.start, zone);
  const label = clock(
    t.start,
    zone,
    h24,
    repeated?.has(date + time) || (oneOff && instants(date, time, zone).length > 1),
  );
  const seats =
    t.seatsRemaining !== undefined
      ? t.seatsRemaining + " left"
      : t.seatNotice === "almost-full"
        ? "Almost full"
        : t.seatNotice === "filling"
          ? "Filling fast"
          : "";
  return (
    <button
      className="av-slot"
      data-local={comparison}
      type="button"
      aria-description={showDay ? undefined : dayLabel(date, "full")}
      {...button}
      onClick={select}
    >
      {showDay && <span>{dayLabel(date, "full")}</span>}
      <strong>{label}</strong>
      {comparison && <small className="av-file-flag">{flagText[comparison]}</small>}
      {seats && <small> {seats}</small>}
      {showDay && <ChevronRight />}
    </button>
  );
}

export function GuestNotice({ proposing = false }: { proposing?: boolean }) {
  return (
    <small>
      {proposing
        ? "The organizer will see these choices. Times stay available until one is confirmed. Save the private link to check their decision. No email will be sent."
        : "Details are shared with the organizer. No emails or invitations will be sent. Save the confirmation link to manage your booking."}
    </small>
  );
}
