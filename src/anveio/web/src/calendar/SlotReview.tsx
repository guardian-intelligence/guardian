import { useOwner24HourTime } from "./ownerClock";
import { offeredStarts } from "./bookingGrid";
import { useState, useRef } from "react";
import { Check, CircleAlert, RefreshCw } from "lucide-react";
import { useData, manage, saveOnce, useTask } from "./client";
import { fixedMoveLength, type Booking, type BookingContext } from "./model";
import type { GridMeeting, GridLink } from "./bookingViews";
import { canBypass, restrictionLabels, type CheckResult } from "./restrictions";
import { clock, dayAt, instants, iso, rangeLabel, today, validDay, wall } from "./time";
import { ErrorLine, Loading, Toggle, Zone } from "./ui";

type Props = {
  event: GridLink;
  data: Pick<BookingContext, "profile" | "schedules" | "hosts">;
  booking?: Booking | GridMeeting;
  initialStart?: string;
  onMoved?: (saved: Booking) => void;
};
export function SlotReview({ event: e, data, booking, onMoved, initialStart }: Props) {
  const h24 = useOwner24HourTime();
  const [zone, setZone] = useState(
    (initialStart ? data.profile.timeZone : undefined) ??
      booking?.timeZone ??
      e.timeZone ??
      data.schedules.find((s) => s.id === e.scheduleId)?.timeZone ??
      data.schedules.find((s) => s.isDefault)?.timeZone ??
      data.profile.timeZone,
  );
  const offered = booking ? offeredStarts(booking, e) : e.options;
  const startTime = initialStart ?? booking?.start ?? offered?.[0];
  const [opened] = useState({ booking: booking?.version, event: e.version });
  const stale = booking && (booking.version !== opened.booking || e.version !== opened.event);
  const retry = useRef<{ value: string; key: string } | null>(null);
  const [date, setDate] = useState(startTime ? wall(startTime, zone).date : dayAt(today(zone), 1));
  const [time, setTime] = useState(startTime ? wall(startTime, zone).time : "10:00");
  const [hostId, setHost] = useState(
    booking && e.mode === "roundRobin" ? (booking.hostIds[0] ?? "") : "",
  );
  const lengths =
    booking &&
    ("multi" in booking ? booking.multi || booking.timeOptions : fixedMoveLength(booking))
      ? [booking.lengthInMinutes]
      : [...new Set([e.lengthInMinutes, ...e.lengthInMinutesOptions])].sort((a, b) => a - b);
  const [duration, setDuration] = useState(
    booking && lengths.includes(booking.lengthInMinutes)
      ? booking.lengthInMinutes
      : e.lengthInMinutes,
  );
  const [choice, pick] = useState(startTime ?? "");
  const [accept, allow] = useState("");
  const [reason, change] = useState("");
  const task = useTask();
  const times =
    validDay(date) && /^\d\d:\d\d$/.test(time) ? instants(date, time, zone).map(iso) : [];
  const start = times.find((t) => t === choice) ?? times[0] ?? "";
  const q = new URLSearchParams({ start, duration: String(duration) });
  if (hostId) q.set("hostId", hostId);
  if (booking) q.set("bookingUid", booking.uid);
  const check = useData<CheckResult>(
    start ? "event-types/" + e.id + "/troubleshoot?" + q : "",
    true,
  );
  const info = check.data;
  const overrideHost = e.mode === "personal" ? "owner" : e.mode === "roundRobin" ? hostId : "";
  const selected = info?.hosts.find((h) => h.id === overrideHost);
  const bypass =
    !!booking &&
    !!selected &&
    !info?.available &&
    selected.restrictions.length > 0 &&
    selected.restrictions.every((code) =>
      canBypass(code, {
        hostId: overrideHost,
        allowBookingOutOfBounds: false,
        allowConflicts: false,
        skipBookingLimits: false,
      }),
    );
  const key = [
    booking?.version,
    start,
    duration,
    overrideHost,
    selected?.restrictions.join(","),
  ].join(".");
  const useOverride = bypass && accept === key;
  const canMove =
    !stale &&
    (!offered || offered.includes(start)) &&
    start !== booking?.start &&
    (info?.available || useOverride) &&
    !task.pending;
  if (stale)
    return (
      <p role="alert">This booking or link changed. Reopen Reschedule to check its current time.</p>
    );
  return (
    <div className="av-stack">
      {booking && (
        <div>
          <strong>Current time</strong>
          <p>{rangeLabel(booking.start, booking.end, zone, h24)}</p>
        </div>
      )}
      <div className="av-row av-wrap">
        <Zone
          value={zone}
          choose={(z) => {
            if (start) {
              const next = wall(start, z);
              setTime(next.time);
              setDate(next.date);
              pick(start);
            }
            setZone(z);
          }}
        />
        <button className="av-icon" type="button" aria-label="Check again" onClick={check.refresh}>
          <RefreshCw />
        </button>
      </div>
      {offered ? (
        <label>
          Offered time
          <select
            value={start}
            onChange={(ev) => {
              const t = ev.target.value;
              const next = wall(t, zone);
              setDate(next.date);
              setTime(next.time);
              pick(t);
            }}
          >
            {offered.map((t) => (
              <option key={t} value={t}>
                {rangeLabel(t, iso(Date.parse(t) + duration * 60000), zone, h24)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="av-row">
          <label>
            Date
            <input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
          </label>
          <label>
            Start time
            <input type="time" value={time} onChange={(ev) => setTime(ev.target.value)} />
          </label>
        </div>
      )}
      {!offered && times.length > 1 && (
        <label>
          Which occurrence?
          <select value={start} onChange={(ev) => pick(ev.target.value)}>
            {times.map((t) => (
              <option key={t} value={t}>
                {clock(t, zone, h24, true)} · {t.slice(11, 16)} UTC
              </option>
            ))}
          </select>
        </label>
      )}
      {lengths.length > 1 && (
        <label>
          Duration
          <select value={duration} onChange={(ev) => setDuration(+ev.target.value)}>
            {lengths.map((v) => (
              <option key={v} value={v}>
                {v} min
              </option>
            ))}
          </select>
        </label>
      )}
      {e.mode === "roundRobin" && (
        <label>
          Host
          <select value={hostId} onChange={(ev) => setHost(ev.target.value)}>
            <option value="">Automatic assignment</option>
            {data.hosts
              .filter((h) => e.hostIds.includes(h.id))
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {!start ? (
        <p role="alert">Choose a time that exists on this date in this time zone.</p>
      ) : check.error ? (
        <ErrorLine>{check.error}</ErrorLine>
      ) : !info ? (
        <Loading />
      ) : (
        <section className="av-stack av-subgroup" role="status" aria-label="Availability result">
          <div className="av-actions">
            {info.available ? <Check /> : <CircleAlert />}
            <strong>{info.available ? "Available" : "Unavailable"}</strong>
          </div>
          <small>{rangeLabel(info.start, info.end, zone, h24)}</small>
          {booking && booking.attendee.timeZone !== zone && (
            <small>
              For {booking.attendee.name} ·{" "}
              {rangeLabel(info.start, info.end, booking.attendee.timeZone, h24)}
            </small>
          )}
          {info.hosts.map((h) => (
            <div key={h.id}>
              <strong>{h.name}</strong>
              {h.available ? (
                <p>{info.selected.includes(h.id) ? "Selected host" : "Available"}</p>
              ) : (
                h.restrictions.map((code) => <p key={code}>{restrictionLabels[code]}</p>)
              )}
            </div>
          ))}
        </section>
      )}
      {booking && (
        <>
          {bypass && (
            <Toggle
              label="Override the selected host’s hours or notice"
              checked={useOverride}
              onChange={(yes) => allow(yes ? key : "")}
              hint="This exception will be recorded in the organizer’s history."
            />
          )}
          {duration !== booking.lengthInMinutes && (
            <p>
              Duration will change from {booking.lengthInMinutes} to {duration} minutes.
            </p>
          )}
          <label>
            Reason for moving
            <textarea maxLength={2000} value={reason} onChange={(ev) => change(ev.target.value)} />
          </label>
          <small>No messages will be sent. Share the new time with your guest after saving.</small>
          <div className="av-actions end">
            <button
              type="button"
              className="primary"
              disabled={!canMove}
              onClick={() =>
                void task.run(async () => {
                  if (!canMove) return;
                  const body = {
                    start,
                    reschedulingReason: reason,
                    lengthInMinutes: duration,
                    ...(useOverride ? { expectedOverrides: selected?.restrictions } : {}),
                  };
                  let saved: Booking;
                  if (overrideHost) {
                    const path =
                      `bookings/${useOverride ? "force" : "with-host"}/${overrideHost}/${booking.uid}/reschedule` as const;
                    const value = JSON.stringify({ path, body, version: opened.booking });
                    if (retry.current?.value !== value)
                      retry.current = { value, key: crypto.randomUUID() };
                    saved = await saveOnce<Booking>(path, {
                      owner: true,
                      body,
                      key: retry.current.key,
                      version: booking.version,
                    });
                  } else {
                    saved = await manage<Booking>(
                      "bookings/" + booking.uid + "/reschedule",
                      body,
                      "POST",
                      booking.version,
                    );
                  }
                  onMoved?.(saved);
                })
              }
            >
              {useOverride ? "Move with override" : "Confirm move"}
            </button>
          </div>
        </>
      )}
      <ErrorLine>{task.error}</ErrorLine>
    </div>
  );
}
