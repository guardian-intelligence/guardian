import { useState } from "react";
import {
  ArrowLeft,
  Clock3,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  ChevronRight,
} from "lucide-react";
import { absolute, api, useData, useTask } from "./client";
import { DayTimes } from "./DayTimes";
import { GuestFields, useGuestFields } from "./GuestFields";
import { useSlotWindow } from "./useSlotWindow";
import { embedAction, embeddedPath } from "./embedding";
import {
  Avatar,
  Brand,
  Month,
  PageError,
  Loading,
  ErrorLine,
  TimeFormat,
  Zone,
  CopyButton,
  Modal,
} from "./ui";

import { bookingPath, prefix, profilePath, type Slot } from "./model";
import type { LoopReceipt, PublicSequence } from "./sequenceModel";
import {
  clock,
  dayAt,
  dayLabel,
  deviceZone,
  monthAt,
  wall,
  instants,
  iso,
  MINUTE,
  rangeLabel,
} from "./time";

import { useGuestClock } from "./visitorTime";
const receiptPath = (id: string) => prefix + "/sequence#" + id;
const endpoint = (uid: string) => "event-type-sequences/" + uid;

export function SequenceBooker({
  info,
  existing,
  leave,
}: {
  info: PublicSequence;
  existing?: LoopReceipt;
  leave?: () => void;
}) {
  const [zone, setZone] = useState(existing?.zone ?? deviceZone());
  const [h24, format] = useGuestClock();
  const [date, setDate] = useState("");
  const [month, move] = useState("");
  const [choice, select] = useState<Slot>();
  const [key] = useState(() => crypto.randomUUID());
  const form = useGuestFields(info, zone, !!existing);
  const task = useTask();
  const base = endpoint(info.uid);
  const query = new URLSearchParams({
    start: dayAt(info.firstDay, -1),
    end: dayAt(info.lastDay, 1),
    timeZone: zone,
    format: "range",
  });
  if (existing) query.set("sequenceBookingUidToReschedule", existing.uid);
  const times = useSlotWindow({
    resource: base + "/slots",
    query,
    oneOff: false,
    zone,
    from: info.firstDay,
    to: info.lastDay,
    page: month,
    selected: date,
    span: 1,
    guest: existing?.receiptId,
    omit: existing?.start,
  });
  const visible = times.days.get(times.day) ?? [];
  const confirm = () =>
    task.run(async () => {
      if (!choice) return;
      const result = existing
        ? await api<LoopReceipt>("sequence-booking/reschedule", {
            guest: existing.receiptId,
            version: existing.revision,
            body: { start: choice.start, reschedulingReason: form.payload.notes },
          })
        : await api<LoopReceipt>(base + "/bookings", {
            key,
            version: info.revision,
            body: {
              start: choice.start,
              ...form.payload,
            },
          });
      embedAction(
        existing
          ? "rescheduled"
          : result.segments.some((b) => b.status === "pending")
            ? "requested"
            : "confirmed",
      );
      location.replace(embeddedPath(receiptPath(result.receiptId)));
      if (existing) location.reload();
    });
  let offset = 0;
  return (
    <main className="av-visitor" data-theme={info.theme}>
      <div className="av-topbar">
        {leave && (
          <button className="quiet" onClick={leave}>
            <ArrowLeft />
            Return to bookings
          </button>
        )}
      </div>
      <div className={"av-surface av-booker " + (choice ? "is-form" : "is-month")}>
        <aside className="av-summary">
          <Avatar name={info.teamName} />
          <a href={profilePath(info.username)}>{info.teamName}</a>
          <h1>{info.title}</h1>
          {info.description && <p className="av-description">{info.description}</p>}
          <div className="av-line">
            <Clock3 />
            {info.segments.length} meetings · {info.totalLengthMinutes} min
          </div>
          {choice && <strong>{rangeLabel(choice.start, choice.end, zone, h24)}</strong>}
          <Zone
            value={zone}
            choose={(z) => {
              setZone(z);
              setDate("");
              move("");
            }}
          />
          <ol className="av-itinerary">
            {info.segments.map((segment) => {
              const start = choice ? Date.parse(choice.start) + offset * MINUTE : 0;
              offset += segment.lengthMinutes;
              return (
                <li key={segment.position}>
                  <strong>{segment.title}</strong>
                  <small>
                    {choice
                      ? rangeLabel(
                          iso(start),
                          iso(start + segment.lengthMinutes * MINUTE),
                          zone,
                          h24,
                        )
                      : segment.lengthMinutes + " min"}
                  </small>
                  {segment.fixedHosts.length > 0 && (
                    <small>
                      With {segment.fixedHosts.map((h) => h.name).join(", ")}
                      {segment.schedulingType === "roundRobin" ? " and a rotating host" : ""}
                    </small>
                  )}
                  {segment.requiresConfirmation && <small>Requires confirmation</small>}
                </li>
              );
            })}
          </ol>
        </aside>

        {choice ? (
          <form
            className="av-fields av-guest-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              void confirm();
            }}
          >
            {existing && <h2>Move all meetings</h2>}
            <GuestFields form={form} />
            <small>
              All meetings are checked together when you confirm. Save the link on the next screen
              to manage them.
            </small>
            <ErrorLine>{task.error}</ErrorLine>
            {task.error && form.recovery}
            <div className="av-actions end">
              <button
                type="button"
                disabled={task.pending}
                onClick={() => {
                  select(undefined);
                  task.setError("");
                  times.refresh();
                }}
              >
                Back
              </button>
              <button className="primary" disabled={task.pending}>
                {existing ? "Confirm new times" : "Confirm meetings"}
              </button>
            </div>
          </form>
        ) : times.error ? (
          <div className="av-pad">
            <ErrorLine>{times.error}</ErrorLine>
            <button onClick={times.refresh}>Reload times</button>
          </div>
        ) : !times.dateIndexReady ? (
          <Loading />
        ) : times.empty ? (
          <section className="av-pad av-stack">
            <h2>No times available</h2>
            <p>There is no opening for all the meetings together.</p>
            <button onClick={times.refresh}>Refresh</button>
          </section>
        ) : (
          <>
            <Month
              date={times.day}
              month={times.month}
              zone={zone}
              weekStart={info.weekStart}
              min={times.min}
              max={times.max}
              move={(d) => {
                move(d);
                setDate("");
              }}
              pick={(d) => {
                move(monthAt(d));
                setDate(d);
              }}
              enabled={(d) => times.dates.includes(d)}
            />
            <section className="av-time-list">
              <div className="av-row">
                <h2>{times.day ? dayLabel(times.day) : "Available times"}</h2>
                <TimeFormat h24={h24} set={format} />
              </div>
              {!times.data ? (
                <Loading />
              ) : (
                <DayTimes
                  key={times.day + "@" + zone}
                  slots={visible}
                  zone={zone}
                  h24={h24}
                  render={(slot) => {
                    const at = wall(slot.start, zone);
                    const label = clock(
                      slot.start,
                      zone,
                      h24,
                      instants(at.date, at.time, zone).length > 1,
                    );
                    return (
                      <button
                        className="av-slot"
                        key={slot.start}
                        aria-label={dayLabel(at.date, "full") + " at " + label}
                        onClick={() => {
                          select(slot);
                          embedAction("selected");
                        }}
                      >
                        <strong>{label}</strong>
                      </button>
                    );
                  }}
                />
              )}
            </section>
          </>
        )}
      </div>
      <footer>
        <Brand />
      </footer>
    </main>
  );
}

function MoveGroup({ group, leave }: { group: LoopReceipt; leave: () => void }) {
  const state = useData<PublicSequence>(endpoint(group.sequenceUid));
  if (state.error) return <PageError error={state.error} reload={leave} />;
  if (!state.data) return <Loading />;
  return <SequenceBooker info={state.data} existing={group} leave={leave} />;
}
export function SequenceReceipt({ receipt }: { receipt: string }) {
  const [h24] = useGuestClock();
  const state = useData<LoopReceipt>("sequence-booking", false, receipt);
  const [move, change] = useState(false),
    [cancel, confirm] = useState(false);
  const [reason, explain] = useState("");
  const task = useTask();
  if (state.error) return <PageError error={state.error} reload={state.refresh} />;
  const loop = state.data;
  if (!loop) return <Loading />;
  if (move)
    return (
      <MoveGroup
        group={loop}
        leave={() => {
          change(false);
          state.refresh();
        }}
      />
    );
  const accepted = loop.segments.every((b) => b.status === "accepted");
  const pending = loop.segments.some((b) => b.status === "pending");
  const closed = loop.segments.every((b) => b.status === "cancelled" || b.status === "rejected");
  return (
    <main className="av-visitor">
      <div className="av-surface av-result">
        <span className="av-success">
          {closed ? <CalendarX /> : pending ? <CalendarClock /> : <CalendarCheck />}
        </span>
        <h1>
          {closed
            ? "Meetings closed"
            : accepted
              ? "You’re booked"
              : pending
                ? "Awaiting confirmation"
                : "Booking details"}
        </h1>
        <p>
          {loop.title} · {loop.zone.replaceAll("_", " ")}
        </p>
        <div className="av-stack">
          {loop.segments.map((b) => (
            <a
              key={b.position}
              href={bookingPath(b.receiptId)}
              target="_blank"
              rel="noreferrer"
              className="av-surface av-pad av-row av-meeting-summary"
            >
              <div>
                <h2 className="av-subheading">{b.title}</h2>
                <p>{rangeLabel(b.start, b.end, loop.zone, h24)}</p>
                <small>
                  {b.hosts.map((h) => h.name).join(", ")} · {b.status}
                </small>
              </div>
              <ChevronRight />
            </a>
          ))}
          <p>Open a meeting to add it to your calendar or manage it individually.</p>
          {!closed && (
            <>
              <small>Keep this private link. Anyone with it can manage the meetings.</small>
              <div className="av-actions">
                <CopyButton label="Copy private link" text={absolute(receiptPath(receipt))} />
                {loop.canMove && <button onClick={() => change(true)}>Reschedule all</button>}
                {loop.canCancel && (
                  <button className="quiet danger" onClick={() => confirm(true)}>
                    Cancel remaining meetings
                  </button>
                )}
              </div>
              <button className="quiet" onClick={state.refresh}>
                Check status
              </button>
            </>
          )}
        </div>
      </div>
      {cancel && (
        <Modal title="Cancel remaining meetings?" close={() => confirm(false)}>
          <div className="av-stack">
            <label>
              Reason {loop.cancellationReasonRequired && <span className="required">*</span>}
              <textarea
                required={loop.cancellationReasonRequired}
                maxLength={2000}
                value={reason}
                onChange={(ev) => explain(ev.target.value)}
              />
            </label>
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-actions end">
              <button onClick={() => confirm(false)}>Keep meetings</button>
              <button
                disabled={task.pending || (loop.cancellationReasonRequired && !reason.trim())}
                className="danger"
                onClick={() =>
                  task.run(async () => {
                    await api("sequence-booking/cancel", {
                      body: { cancellationReason: reason },
                      guest: receipt,
                      version: loop.revision,
                    });
                    confirm(false);
                    state.refresh();
                    embedAction("cancelled");
                  })
                }
              >
                Yes, cancel all
              </button>
            </div>
          </div>
        </Modal>
      )}
      <footer>
        <Brand />
      </footer>
    </main>
  );
}
