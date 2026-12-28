import { useOwner24HourTime } from "./ownerClock";
import { useEffect, useMemo, useRef } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { useData, useLiveChecks } from "./client";
import { blockLabels, type AgendaBlock, type Agenda } from "./calendarModel";
import { active, prefix } from "./model";
import type { CalendarData, GridMeeting } from "./bookingViews";
import { dayLabel, iso, rangeLabel, validDay } from "./time";
import { deadlineLabel } from "./deadline";
import { Modal } from "./ui";
import { byDay } from "./bookingGrid";

export type Entry = GridMeeting | AgendaBlock;
export function useBlocks(
  days: string[],
  zone: string,
  enabled: boolean,
  paused: boolean,
  revision: string,
) {
  const valid = days.filter(validDay);
  const query = new URLSearchParams({
    dateFrom: valid[0] ?? "",
    dateTo: valid.at(-1) ?? "",
    timeZone: zone,
  });
  const resource = enabled && valid.length ? "calendars/agenda?" + query : "";
  const result = useData<Agenda>(resource, true);
  // A booking can remove held options or move a meeting buffer. Reconcile
  // those blocks when the organizer receives a newer booking snapshot.
  const last = useRef(revision);
  const refresh = result.refresh;
  useEffect(() => {
    if (last.current !== revision) {
      last.current = revision;
      if (resource) refresh();
    }
  }, [revision, refresh, resource]);
  useLiveChecks(!!resource && !paused, result.refresh);
  const blocks = useMemo(
    () => byDay(result.data?.blocks ?? [], days, zone),
    [result.data, days, zone],
  );
  return { ...result, blocks };
}

export function BlockDetails({
  block: b,
  zone,
  data,
  close,
}: {
  block: AgendaBlock;
  zone: string;
  data: Pick<CalendarData, "schedules">;
  close: () => void;
}) {
  const h24 = useOwner24HourTime();
  const schedule = data.schedules.find((s) => s.id === b.scheduleId);
  const calendar = ["google", "calendar", "imported"].includes(b.kind);
  return (
    <Modal title={blockLabels[b.kind]} close={close}>
      <div className="av-stack">
        {b.title !== blockLabels[b.kind] && <strong>{b.title}</strong>}
        <p>{rangeLabel(b.start, b.end, zone, h24)}</p>
        {schedule && <small>Applies to {schedule.name}</small>}
        {b.expiresAt && (
          <small>
            {b.kind === "hold" ? "Guest hold expires " : "Reserved until "}
            {deadlineLabel(b.expiresAt, zone, h24)}. This includes any meeting buffers.
          </small>
        )}
        {b.kind === "imported" && (
          <small>This is a snapshot. Re-import the calendar file to update its busy times.</small>
        )}
        {b.kind === "google" && (
          <small>Only the time range is available from the calendar provider.</small>
        )}
        <div className="av-actions">
          {b.inviteId ? (
            <a className="av-btn" href={prefix + "/invitation/" + b.inviteId}>
              View invite
            </a>
          ) : b.bookingUid ? (
            <a className="av-btn" href={prefix + "/bookings?uid=" + b.bookingUid}>
              View booking
            </a>
          ) : b.kind === "away" || b.kind === "busy" ? (
            <a className="av-btn" href={prefix + "/availability"}>
              Availability
            </a>
          ) : calendar ? (
            <a className="av-btn" href={prefix + "/apps"}>
              Calendars
            </a>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

export function availabilityOverlaps(
  items: Map<string, GridMeeting[]>,
  blocks: Map<string, AgendaBlock[]>,
  data: Pick<CalendarData, "schedules" | "links">,
  now: number,
) {
  const fallback = data.schedules.find((s) => s.isDefault)?.id;
  const schedules = new Map(data.links.map((e) => [e.id, e.scheduleId ?? fallback]));
  const pairs = new Map<string, { booking: GridMeeting; block: AgendaBlock }>();
  for (const [day, bookings] of items) {
    const periods = blocks.get(day) ?? [];
    for (const booking of bookings) {
      if (
        pairs.has(booking.uid) ||
        !active(booking) ||
        booking.end <= iso(now) ||
        !booking.hostIds.includes("owner")
      )
        continue;
      const id = schedules.get(booking.eventTypeId) ?? fallback;
      for (const block of periods) {
        // A buffered edge, another time held for the same link or a second seat
        // is not a second meeting. Only flag direct overlaps with busy periods.
        if (
          block.kind === "option" ||
          block.kind === "hold" ||
          block.kind === "buffer" ||
          (block.scheduleId && block.scheduleId !== id)
        )
          continue;
        if (block.start < booking.end && block.end > booking.start) {
          pairs.set(booking.uid, { booking, block });
          break;
        }
      }
    }
  }
  return [...pairs.values()];
}

export function OverlapList({
  rows,
  zone,
  select,
}: {
  rows: ReturnType<typeof availabilityOverlaps>;
  zone: string;
  select: (id: string) => void;
}) {
  const h24 = useOwner24HourTime();
  if (!rows.length) return null;
  return (
    <details className="av-subgroup av-overlaps">
      <summary>
        <TriangleAlert />
        Possible overlaps <span className="av-count">{rows.length}</span>
        <ChevronDown />
      </summary>
      <p>
        Review these meetings before making changes. A calendar may include a copy of the same
        booking.
      </p>
      <div className="av-rows">
        {rows.map(({ booking: b, block: item }) => (
          <button className="av-item" key={b.uid} onClick={() => select(b.uid)}>
            <span className="av-item-body">
              <strong>
                {b.title} · {b.attendee.name}
              </strong>
              <small>{rangeLabel(b.start, b.end, zone, h24)}</small>
              <small>
                {blockLabels[item.kind]} · {item.title} ·{" "}
                {rangeLabel(item.start, item.end, zone, h24)}
              </small>
            </span>
          </button>
        ))}
      </div>
    </details>
  );
}

export function SnapshotNotice({ agenda }: { agenda: Agenda }) {
  return agenda.coverage.map((c) => (
    <small key={c.name + c.through}>
      Recurring times for {c.name} were imported through {dayLabel(c.through, "full")}. Later dates
      are unavailable on affected schedules.{" "}
      <a className="av-under" href={prefix + "/apps"}>
        Refresh calendar
      </a>
    </small>
  ));
}
