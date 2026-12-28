import { useState, type RefObject, type PointerEvent, type KeyboardEvent } from "react";
import type { Booking } from "./model";
import type { CalendarData, GridMeeting, GridLink } from "./bookingViews";
import { clock, rangeLabel } from "./time";
import {
  dragEligible,
  keyboardTime,
  minRows,
  offeredStarts,
  targetTime,
  type CalendarAxis,
  type DropTarget,
} from "./bookingGrid";
import { gridPoint, useGridDrag } from "./useGridDrag";
import { SlotReview } from "./SlotReview";
import { Modal } from "./ui";

const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
const shortcuts = arrows.map((arrow) => "Shift+" + arrow).join(" ");
export type MoveDraft = { booking: GridMeeting; event: GridLink; start: string };
type Source = Omit<MoveDraft, "start"> & { row: number; offset: number };
type Args = {
  container: RefObject<HTMLElement | null>;
  axis: CalendarAxis;
  zone: string;
  h24: boolean;
  now: number;
  links: Map<string, GridLink>;
  review: (draft: MoveDraft) => void;
  rowHeight: number;
};
export function useBookingDrag({
  container,
  axis,
  zone,
  h24,
  links,
  review,
  now,
  rowHeight,
}: Args) {
  const [notice, tell] = useState("");
  const drag = useGridDrag<Source, DropTarget | undefined>(
    container,
    ({ booking, event, row, offset }, box, p) => {
      const point = gridPoint(box, p, axis.ticks.length);
      if (!point) return;
      return targetTime(axis, { ...point, row: point.row - offset }, row, booking, event);
    },
    ({ booking, event }, time) => {
      if (!time) {
        tell(
          offeredStarts(booking, event)
            ? "Choose a highlighted time from the invitation."
            : "Meeting unchanged. Choose a time inside the calendar.",
        );
        return;
      }
      if (booking.start !== time.start) review({ booking, event, start: time.start });
    },
  );
  const { preview } = drag;
  function bind(b: GridMeeting, i: number, row: number) {
    const event = links.get(b.eventTypeId);
    if (!dragEligible(b, event, now) || !axis.columns[i]!.index.has(Date.parse(b.start))) return;
    return {
      "data-movable": true,
      "aria-keyshortcuts": shortcuts,
      "data-moving": preview?.source.booking.uid === b.uid || undefined,
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        if (e.pointerType !== "mouse" && !(e.target as Element).closest("[data-move-handle]"))
          return;
        const point =
          container.current &&
          gridPoint(container.current, { x: e.clientX, y: e.clientY }, axis.ticks.length);
        if (!point) return;
        tell("");
        drag.start(e, { booking: b, event, row, offset: point.row - row });
      },
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
        if (!e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !arrows.includes(e.key)) return;
        e.preventDefault();
        const start = keyboardTime(b, event, zone, e.key);
        if (start) {
          tell("");
          review({ booking: b, event, start });
        } else tell("No matching time. Open the booking to review available times.");
      },
    };
  }
  const target = preview?.result;
  const options = preview && offeredStarts(preview.source.booking, preview.source.event);
  const hint = preview
    ? target
      ? target.start === preview.source.booking.start
        ? "Original time"
        : rangeLabel(target.start, target.end, zone, h24, "compact") + " · Release to review"
      : options
        ? "Drop on a highlighted option from this invitation."
        : "Drop inside a day at a valid time."
    : notice || "Drag a meeting or use Shift + arrow keys to review a new time.";
  function guides(i: number) {
    if (!preview) return;
    const col = axis.columns[i]!;
    return (
      <>
        {options?.map((t) => {
          const row = col.index.get(Date.parse(t));
          if (row === undefined || t === preview.source.booking.start || Date.parse(t) <= now)
            return null;
          return (
            <div
              key={t}
              aria-hidden
              className="av-drop-guide"
              style={{
                top: Math.min(row, col.rows - minRows) * rowHeight,
                height: minRows * rowHeight,
              }}
            >
              {clock(t, zone, h24)}
            </div>
          );
        })}
        {target?.index === i && (
          <div
            aria-hidden
            className="av-drop-guide av-destination"
            style={{ top: target.top * rowHeight, height: target.height * rowHeight }}
          >
            {clock(target.start, zone, h24)} – {clock(target.end, zone, h24)}
          </div>
        )}
      </>
    );
  }
  return { bind, handlers: drag.handlers, hint, guides, active: !!preview };
}

export function MoveReview({
  draft,
  data,
  close,
  refresh,
}: {
  draft: MoveDraft;
  data: CalendarData;
  close: () => void;
  refresh: (saved: Booking) => void;
}) {
  const { booking, event, start } = draft;
  const stale =
    data.bookings.find((b) => b.uid === booking.uid)?.version !== booking.version ||
    data.links.find((e) => e.id === event.id)?.version !== event.version;
  return (
    <Modal title="Review move" close={close}>
      <div className="av-stack">
        <h3>
          {booking.title} · {booking.attendee.name}
        </h3>
        {stale ? (
          <p role="alert">
            The booking or link changed. Close this review and choose the time again.
          </p>
        ) : (
          <SlotReview
            data={data}
            event={event}
            booking={booking}
            initialStart={start}
            onMoved={(saved) => {
              close();
              refresh(saved);
            }}
          />
        )}
      </div>
    </Modal>
  );
}
