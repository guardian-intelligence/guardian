import { useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { MeetingSummary } from "./BookingCard";
import { saveOnce, useData, useTask } from "./client";
import { GuestFields, useGuestFields } from "./GuestFields";
import { HostTimes, overrides, type HostSlot } from "./HostTimes";
import { prefix, type Booking, type Listing } from "./model";
import { useOwner24HourTime } from "./ownerClock";
import { restrictionLabels } from "./restrictions";
import { dateIn, monthAt, rangeLabel, today } from "./time";
import { ErrorLine, Loading, Toggle, Zone } from "./ui";

export default function BookForGuest({ id }: { id: string }) {
  const link = useData<Listing>("event-types/" + id + "/host-booking", true);
  return (
    <div className="av-host-booking">
      <header className="av-actions">
        <a className="av-btn quiet" href={prefix + "/links"}>
          <ArrowLeft />
          Links
        </a>
        <span aria-hidden="true">/</span>
        <strong>Book for a guest</strong>
      </header>
      {link.data ? (
        <Schedule info={link.data} />
      ) : link.error ? (
        <>
          <ErrorLine>{link.error}</ErrorLine>
          <button onClick={link.refresh}>Try again</button>
        </>
      ) : (
        <Loading />
      )}
    </div>
  );
}

function Schedule({ info }: { info: Listing }) {
  const router = useRouter();
  const zone = info.timeZone;
  const current = today(zone);
  const first = info.firstDay <= info.lastDay ? info.firstDay : current;
  const [date, pick] = useState(first);
  const [month, move] = useState(monthAt(first));
  const [duration, resize] = useState(info.lengthInMinutes);
  const [h24, format] = useState(useOwner24HourTime());
  const [expanded, expand] = useState(false);
  const [slot, select] = useState<HostSlot>();
  const [agreed, agree] = useState(false);
  const [guestZone, change] = useState(zone);
  const form = useGuestFields(info, guestZone, false, undefined, "organizer");
  const task = useTask();
  const retry = useRef<{ value: string; key: string } | null>(null);
  const durations = [...new Set([info.lengthInMinutes, ...info.lengthInMinutesOptions])].sort(
    (a, b) => a - b,
  );
  const reasons = slot?.overrideReasons ?? [];
  const blocked = reasons.length > 0;
  function choose(selected?: HostSlot) {
    if (selected) pick(dateIn(selected.start, zone));
    agree(false);
    select(selected);
    task.setError("");
  }
  function submit() {
    if (!slot || (blocked && !agreed)) return;
    void task.run(async () => {
      const path = expanded ? "bookings/force/owner" : "bookings/with-host/owner";
      const body = {
        eventTypeId: info.id,
        start: slot.start,
        lengthInMinutes: duration,
        ...form.payload,
        ...(expanded ? { ...overrides, expectedOverrides: reasons } : {}),
      };
      const value = JSON.stringify({ path, body });
      if (retry.current?.value !== value) retry.current = { value, key: crypto.randomUUID() };
      const saved = await saveOnce<Booking>(path, {
        owner: true,
        body,
        version: info.version,
        key: retry.current.key,
      });
      router.history.replace(prefix + "/bookings?uid=" + saved.uid);
    });
  }
  return (
    <div className={"av-surface av-booker " + (slot ? "is-form" : "is-month")}>
      <MeetingSummary
        info={{ ...info, lockTimeZoneToggleOnBookingPage: true }}
        zone={zone}
        changeZone={change}
        h24={h24}
        duration={duration}
        durations={durations}
        resize={resize}
        choice={slot}
      >
        {!slot && (
          <div className="av-host-option">
            <span>Booking options</span>
            <Toggle
              label="Book any time"
              checked={expanded}
              onChange={(value) => {
                expand(value);
                if (
                  !value &&
                  (date < info.firstDay ||
                    date > info.lastDay ||
                    month > monthAt(info.lastDay) ||
                    month < monthAt(info.firstDay))
                ) {
                  pick(first);
                  move(monthAt(first));
                }
              }}
            />
          </div>
        )}
      </MeetingSummary>
      {slot ? (
        <form
          autoComplete="off"
          className="av-fields av-guest-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <GuestFields form={form} />
          {blocked && (
            <div className="av-review" role="group" aria-label="Restrictions">
              <div className="av-line">
                <ShieldAlert aria-hidden="true" />
                <strong>This time is normally blocked</strong>
              </div>
              <ul>
                {reasons.map((r) => (
                  <li key={r}>{restrictionLabels[r]}</li>
                ))}
              </ul>
              <label className="av-check">
                <input
                  type="checkbox"
                  required
                  checked={agreed}
                  onChange={(e) => agree(e.target.checked)}
                />
                Override for this meeting only
              </label>
            </div>
          )}
          <div>
            <strong>Guest time zone</strong>
            <Zone value={guestZone} choose={change} />
            {zone !== guestZone && (
              <small>{rangeLabel(slot.start, slot.end, guestZone, h24)}</small>
            )}
          </div>
          <p>This saves the booking in Anveio. No email or calendar invitation will be sent.</p>
          <ErrorLine>{task.error}</ErrorLine>
          <div className="av-actions end">
            <button type="button" disabled={task.pending} onClick={() => choose()}>
              Back
            </button>
            <button
              type="submit"
              className="primary"
              disabled={task.pending || (blocked && !agreed)}
            >
              {task.pending ? "Saving…" : "Confirm booking"}
            </button>
          </div>
        </form>
      ) : (
        <HostTimes
          info={info}
          duration={duration}
          h24={h24}
          format={format}
          expanded={expanded}
          month={month}
          move={move}
          date={date}
          pick={pick}
          choose={choose}
        />
      )}
    </div>
  );
}
