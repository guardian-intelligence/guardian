import { BookingLinkFilter } from "./BookingLinkFilter";
import { useNavigate } from "@tanstack/react-router";
import type { WeekIntent } from "./weekIntent";
import { guestTime } from "./GuestTime";
import { useOwner24HourTime } from "./ownerClock";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  GripVertical,
  CalendarPlus,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  List,
} from "lucide-react";
import {
  minRows,
  byDay,
  calendarAxis,
  calendarPeriod,
  dragEligible,
  positions,
  type CalendarSpan,
  type CalendarAxis,
} from "./bookingGrid";
import { MoveReview, useBookingDrag, type MoveDraft } from "./MoveReview";
import { active } from "./model";
import { useData } from "./client";
import type {
  BookingGrid,
  BookingIndex,
  BookingSearch,
  CalendarData,
  GridLink,
  GridMeeting,
} from "./bookingViews";
import { blockLabels } from "./calendarModel";
import {
  BlockDetails,
  SnapshotNotice,
  OverlapList,
  useBlocks,
  availabilityOverlaps,
  type Entry,
} from "./CalendarBlocks";
import {
  clock,
  dayAt,
  dateIn,
  dayIndex,
  dayLabel,
  hm,
  iso,
  MINUTE,
  monthAt,
  rangeLabel,
  today,
  validDay,
  weekdays,
} from "./time";
import { Modal, Segments } from "./ui";

type Choices = { date: string; span: CalendarSpan; link: string; cancelled: boolean };
type Inputs = { data: BookingIndex; refresh: () => void; select: (uid: string) => void };
function parseCalendar(zone: string) {
  const query = new URLSearchParams(location.search);
  const date = query.get("date") ?? "";
  const span = query.get("span");
  return {
    active: query.get("view") === "calendar",
    date: validDay(date) ? date : today(zone),
    span: span === "Day" || span === "Month" ? span : ("Week" as CalendarSpan),
    link: query.get("link") ?? "",
    cancelled: query.get("cancelled") === "1",
  };
}
export function useBookingCalendar({ data, select, refresh }: Inputs) {
  const zone = data.profile.timeZone;
  const [view, set] = useState(() => parseCalendar(zone));
  function change(patch: Partial<typeof view>) {
    const next = { ...view, ...patch };
    const url = new URL(location.href);
    for (const k of ["view", "date", "span", "link", "cancelled"]) url.searchParams.delete(k);
    if (next.active) {
      url.searchParams.set("view", "calendar");
      url.searchParams.set("date", next.date);
      url.searchParams.set("span", next.span);
      if (next.link) url.searchParams.set("link", next.link);
      if (next.cancelled) url.searchParams.set("cancelled", "1");
    }
    window.history.replaceState(history.state, "", url);
    set(next);
  }
  const query: BookingSearch = {
    view: "calendar",
    date: view.date,
    span: view.span,
    cancelled: view.cancelled,
    ...(view.link ? { link: view.link } : {}),
  };
  const result = useData<BookingGrid>(
    view.active ? { path: "workspace/bookings", body: query } : "",
    true,
    undefined,
    undefined,
    true,
    data,
  );
  const days = useMemo(
    () => calendarPeriod(view.date, view.span, data.profile.weekStart),
    [view.date, view.span, data.profile.weekStart],
  );
  const items = useMemo(
    () => byDay(result.data?.bookings ?? [], days, zone),
    [result.data, days, zone],
  );
  return {
    query: view.active ? query : undefined,
    ready: !!result.data && !result.error,
    switcher: (
      <div className="av-segments" role="group" aria-label="Booking view">
        <button
          aria-label="List view"
          title="List view"
          aria-pressed={!view.active}
          onClick={() => change({ active: false })}
        >
          <List />
        </button>
        <button
          aria-label="Calendar view"
          title="Calendar view"
          aria-pressed={view.active}
          onClick={() => change({ active: true })}
        >
          <CalendarRange />
        </button>
      </div>
    ),
    content: view.active ? (
      <>
        {result.error && (
          <div className="av-actions">
            <span role="alert">{result.error}</span>
            <button onClick={result.refresh}>Retry</button>
          </div>
        )}
        <BookingCalendar
          refresh={refresh}
          loading={!result.data}
          data={{ ...data, bookings: result.data?.bookings ?? [], links: result.data?.links ?? [] }}
          select={select}
          view={view}
          change={change}
          days={days}
          items={items}
        />
      </>
    ) : null,
  };
}

type GridProps = {
  days: string[];
  items: Map<string, Entry[]>;
  zone: string;
  select: (uid: string) => void;
  openDate: (date: string) => void;
  colors: Map<string, string>;
};
function caption(b: Entry) {
  return "kind" in b ? b.title : b.title + " · " + b.attendee.name;
}
function quantity(entries: Entry[]) {
  const meetings = entries.filter((e) => !("kind" in e)).length;
  return [
    meetings || !entries.length ? meetings + (meetings === 1 ? " booking" : " bookings") : "",
    entries.length > meetings ? entries.length - meetings + " busy" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function eventTitle(b: Entry, zone: string, h24: boolean) {
  if ("kind" in b)
    return blockLabels[b.kind] + " · " + b.title + " · " + rangeLabel(b.start, b.end, zone, h24);
  return [
    b.title,
    b.attendee.name,
    rangeLabel(b.start, b.end, zone, h24),
    guestTime(b, b.attendee.timeZone, zone, h24),
    b.status,
  ]
    .filter(Boolean)
    .join(" · ");
}
function visual(b: Entry, colors: GridProps["colors"]) {
  if ("kind" in b)
    return {
      "--av-link":
        b.kind === "option" || b.kind === "hold"
          ? "light-dark(#a16a17,#e8b556)"
          : b.kind === "buffer"
            ? "var(--av-muted)"
            : "#7288aa",
    } as CSSProperties;
  return { "--av-link": colors.get(b.eventTypeId) ?? "#08785e" } as CSSProperties;
}
function status(b: Entry) {
  if ("kind" in b) return b.title === blockLabels[b.kind] ? "" : blockLabels[b.kind] + " · ";
  return active(b)
    ? b.status === "pending"
      ? "Unconfirmed · "
      : ""
    : (b.status === "cancelled" ? "Canceled" : "Declined") + " · ";
}
function spanLabel(days: string[], view: Choices) {
  if (view.span === "Month") return dayLabel(view.date, "month");
  if (view.span === "Day") return dayLabel(view.date, "full");
  const start = days[0]!,
    end = days.at(-1)!;
  if (start.slice(0, 7) === end.slice(0, 7)) return dayLabel(start, "month");
  const format = (day: string, year: boolean) =>
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      ...(year ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(Date.parse(day + "T12:00Z"));
  return format(start, start.slice(0, 4) !== end.slice(0, 4)) + " – " + format(end, true);
}
function Month({
  days,
  items,
  zone,
  colors,
  openDate,
  select,
  date,
}: { date: string } & GridProps) {
  const h24 = useOwner24HourTime();
  return (
    <div className="av-surface av-book-month">
      {days.slice(0, 7).map((d) => (
        <small key={d}>{weekdays[dayIndex(d)]!.slice(0, 3)}</small>
      ))}
      {days.map((d) => {
        const entries = items.get(d)!;
        return (
          <div key={d} data-other={monthAt(d) !== monthAt(date)}>
            <button
              className="av-date-button"
              onClick={() => openDate(d)}
              aria-current={d === today(zone) ? "date" : undefined}
              aria-label={dayLabel(d, "full") + " · " + quantity(entries)}
            >
              {Number(d.slice(-2))}
            </button>
            {entries.slice(0, 3).map((b) => (
              <button
                key={b.uid}
                className="av-planned"
                style={visual(b, colors)}
                aria-description={eventTitle(b, zone, h24)}
                title={eventTitle(b, zone, h24)}
                data-status={"kind" in b ? b.kind : b.status}
                data-busy={"kind" in b ? true : undefined}
                onClick={() => select(b.uid)}
              >
                {clock(b.start, zone, h24)} · {status(b)}
                {caption(b)}
              </button>
            ))}
            {entries.length > 3 && (
              <button className="av-additional" onClick={() => openDate(d)}>
                +{entries.length - 3} more
              </button>
            )}
            {!!entries.length && (
              <button
                className="av-month-count"
                aria-label={
                  "Show " +
                  quantity(entries) +
                  " on " +
                  dayLabel(d) +
                  (entries.some((b) => "kind" in b) && entries.some((b) => !("kind" in b))
                    ? " · " + entries.length + " total"
                    : "")
                }
                onClick={() => openDate(d)}
              >
                {entries.length}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

const rowHeight = 1.12;
function OpenTimes({
  column,
  zone,
  h24,
  now,
  offer,
}: {
  column: CalendarAxis["columns"][number];
  zone: string;
  h24: boolean;
  now: number;
  offer: (p: WeekIntent) => void;
}) {
  const [row, mark] = useState<number>();
  const date = column.date;
  const current = dateIn(now, zone);
  if (date < current || date > dayAt(current, 730)) return null;
  const point = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((((e.clientY - rect.top) / rect.height) * column.rows) / 30) * 30;
    const t = column.times[i];
    return t !== undefined && t > now ? i : undefined;
  };
  const t = row !== undefined ? column.times[row] : undefined;
  return (
    <button
      className="av-offer-space"
      type="button"
      aria-label={"Offer times on " + dayLabel(date, "full")}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse") mark(point(e));
      }}
      onPointerLeave={() => mark(undefined)}
      onBlur={() => mark(undefined)}
      onClick={(e) => {
        if (e.detail === 0) {
          offer({ date });
          return;
        }
        const i = point(e);
        if (i !== undefined) offer({ date, start: iso(column.times[i]!) });
      }}
    >
      {t !== undefined && row !== undefined && t > now ? (
        <span aria-hidden="true" style={{ top: row * rowHeight, height: 30 * rowHeight }}>
          + {clock(t, zone, h24, true)}
        </span>
      ) : null}
    </button>
  );
}
function TimedBookings({
  days,
  items,
  zone,
  colors,
  openDate,
  select,
  review,
  links,
  offer,
}: GridProps & {
  offer: (p: WeekIntent) => void;
  review: (draft: MoveDraft) => void;
  links: Map<string, GridLink>;
}) {
  const h24 = useOwner24HourTime();
  const [now, setTime] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const axis = useMemo(() => calendarAxis(days, zone), [days, zone]);
  const events = useMemo(
    () => axis.columns.map((column) => positions(items.get(column.date)!, column)),
    [axis, items],
  );
  const container = useRef<HTMLDivElement>(null);
  const drag = useBookingDrag({ container, axis, zone, h24, links, review, now, rowHeight });
  const primary = events.map((list) => list.filter((c) => !("kind" in c.booking)));
  const sources = primary.some((day) => day.length) ? primary : events;
  const focus = sources.reduce((min, day) => Math.min(min, day[0]?.start ?? Infinity), Infinity);
  const firstDay = sources.findIndex((day) => day.length);
  const initial = useRef(false);
  const height = axis.ticks.length * rowHeight;
  const rules = axis.ticks.flatMap((tick, i) =>
    tick.minute % 60 === 0 || (tick.repeat && !axis.ticks[i - 1]?.repeat)
      ? [{ ...tick, row: i }]
      : [],
  );
  useLayoutEffect(() => {
    const box = container.current;
    if (!box || initial.current) return;
    initial.current = true;
    box.scrollTop = Math.max(0, ((Number.isFinite(focus) ? focus : 9 * 60) - 60) * rowHeight);
    const index = firstDay === -1 ? days.indexOf(today(zone)) : firstDay;
    box.scrollLeft = index > 0 ? (index * (box.scrollWidth - 58)) / days.length : 0;
  }, [days, firstDay, focus, zone]);
  const gridTemplateColumns = "58px repeat(" + days.length + ",minmax(115px,1fr))";
  return (
    <>
      <div
        {...drag.handlers}
        data-dragging={drag.active || undefined}
        className="av-surface av-calendar-scroll"
        data-scroll-restoration-id={[
          "calendar",
          days[0],
          days.length,
          focus,
          events.findIndex((d) => d.length),
        ].join("-")}
        ref={container}
        tabIndex={0}
        role="region"
        aria-label="Booking timeline"
      >
        <div className="av-calendar-times" style={{ gridTemplateColumns }}>
          <div data-grid-corner className="av-calendar-corner">
            <CalendarDays />
          </div>
          {days.map((d) => (
            <button
              key={d}
              className="av-day-header"
              aria-description={dayLabel(d, "full") + " · " + quantity(items.get(d)!)}
              aria-current={d === today(zone) ? "date" : undefined}
              onClick={() => openDate(d)}
            >
              <span>
                {weekdays[dayIndex(d)]!.slice(0, 3)} <strong>{Number(d.slice(-2))}</strong>
              </span>
              <small>{items.get(d)!.length || "–"}</small>
            </button>
          ))}
          <div className="av-ruler" style={{ height }}>
            {rules.map(({ minute, repeat, row }) => (
              <span key={row} style={{ top: row * rowHeight }}>
                {h24 ? hm(minute) : clock(minute * MINUTE, "UTC").replace(":00", "")}
                {repeat ? " ②" : ""}
              </span>
            ))}
          </div>
          {axis.columns.map((col, i) => {
            const current = col.index.get(Math.floor(now / MINUTE) * MINUTE);
            const cells = events[i]!;
            return (
              <div
                className="av-book-column"
                data-grid-day={col.date}
                key={col.date}
                style={{ height }}
              >
                <OpenTimes column={col} {...{ h24, zone, now, offer }} />
                {rules.map(({ row }) => (
                  <div key={row} className="av-book-hour" style={{ top: row * rowHeight }} />
                ))}
                {col.gaps.map((g) => (
                  <div
                    key={g.start}
                    className="av-time-gap"
                    title="No local time in this row"
                    style={{ top: g.start * rowHeight, height: (g.end - g.start) * rowHeight }}
                  />
                ))}
                {cells.map(({ booking: b, start, end, top, lane, width }) => {
                  if (lane >= 4) return null;
                  const more = width > 4 && lane === 3;
                  const attrs = more || "kind" in b ? undefined : drag.bind(b, i, start);
                  const compact = (end - start) * rowHeight < 38;
                  const fraction = 100 / Math.min(width, 4);
                  const label = more
                    ? "See all bookings on " + dayLabel(col.date)
                    : eventTitle(b, zone, h24);
                  return (
                    <button
                      key={b.uid}
                      className="av-planned"
                      data-status={"kind" in b ? b.kind : b.status}
                      data-busy={"kind" in b ? true : undefined}
                      data-compact={compact || undefined}
                      {...attrs}
                      aria-description={
                        attrs
                          ? label + ". Drag or press Shift and an arrow key to reschedule."
                          : label
                      }
                      title={attrs ? label + " · Drag to reschedule" : label}
                      style={{
                        ...visual(b, colors),
                        top: top * rowHeight,
                        height: Math.max(minRows, end - start) * rowHeight - 1,
                        left: fraction * lane + "%",
                        width: "calc(" + fraction + "% - 2px)",
                      }}
                      onClick={() => (more ? openDate(col.date) : select(b.uid))}
                    >
                      {attrs && (
                        <span aria-hidden data-move-handle>
                          <GripVertical />
                        </span>
                      )}
                      {more ? (
                        "+" + (width - 3)
                      ) : compact ? (
                        <span>
                          {clock(b.start, zone, h24)} · {status(b)}
                          {caption(b)}
                        </span>
                      ) : (
                        <>
                          <span>
                            {status(b)}
                            {caption(b)}
                          </span>
                          <span>
                            {clock(b.start, zone, h24, true)} – {clock(b.end, zone, h24, true)}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
                {drag.guides(i)}
                {current !== undefined && (
                  <div className="av-book-now" style={{ top: current * rowHeight }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
      {primary.some((day, i) =>
        day.some(
          ({ booking: b }) =>
            !("kind" in b) &&
            dragEligible(b, links.get(b.eventTypeId), now) &&
            axis.columns[i]!.index.has(Date.parse(b.start)),
        ),
      ) && (
        <small role="status" className="av-drag-hint">
          {drag.hint}
        </small>
      )}
    </>
  );
}

function BookingCalendar({
  data,
  loading,
  refresh,
  select,
  view,
  change,
  days,
  items,
}: Omit<Inputs, "data"> & {
  data: CalendarData;
  loading: boolean;
  view: Choices;
  change: (value: Partial<Choices>) => void;
  days: string[];
  items: Map<string, GridMeeting[]>;
}) {
  const h24 = useOwner24HourTime();
  const navigate = useNavigate();
  const offer = (intent: WeekIntent) => {
    void navigate({ to: "/calendar", state: { anveioWeek: intent } });
  };
  const [draft, review] = useState<MoveDraft>();
  const [moved, acknowledge] =
    useState<Pick<GridMeeting, "start" | "end" | "uid" | "title" | "version">>();
  const saved =
    moved && data.bookings.find((b) => b.uid === moved.uid && b.version === moved.version);
  const [agenda, show] = useState("");
  const { date, span } = view;
  const zone = data.profile.timeZone;
  const shift = (by: number) =>
    span === "Month" ? monthAt(date, by) : dayAt(date, by * (span === "Day" ? 1 : 7));
  const openDate = (d: string) => {
    if (view.span === "Day") show(d);
    else change({ date: d, span: "Day" });
  };
  const colors = new Map(data.links.map((e) => [e.id, e.color]));
  const [overlay, setOverlay] = useState(true);
  const [block, inspect] = useState<import("./calendarModel").AgendaBlock>();
  const periods = useBlocks(days, zone, overlay, !!block || !!agenda || !!draft, data.revision);
  const combined = useMemo(() => {
    const selected = view.link ? data.links.find((e) => e.id === view.link) : undefined;
    const schedule = selected?.scheduleId ?? data.schedules.find((s) => s.isDefault)?.id;
    return new Map<string, Entry[]>(
      days.map((day) => [
        day,
        [
          ...(items.get(day) ?? []),
          ...(periods.blocks.get(day) ?? []).filter(
            (b) => !selected || !b.scheduleId || b.scheduleId === schedule,
          ),
        ],
      ]),
    );
  }, [days, items, periods.blocks, data.links, data.schedules, view.link]);
  function choose(uid: string) {
    const row = periods.data?.blocks.find((item) => item.uid === uid);
    if (row) inspect(row);
    else select(uid);
  }
  const props = { days, items: combined, zone, colors, select: choose, openDate };
  const warnings = useMemo(
    () => availabilityOverlaps(items, periods.blocks, data, Date.now()),
    [items, data, periods.blocks],
  );
  const count = new Set([...items.values()].flat().map((b) => b.uid)).size;
  return (
    <>
      <div className="av-row av-book-bar">
        <div className="av-actions">
          <div className="av-actions">
            <button
              className="av-icon"
              disabled={!validDay(shift(-1))}
              aria-label="Previous period"
              onClick={() => change({ date: shift(-1) })}
            >
              <ChevronLeft />
            </button>
            <button
              className="av-icon"
              disabled={!validDay(shift(1))}
              aria-label="Next period"
              onClick={() => change({ date: shift(1) })}
            >
              <ChevronRight />
            </button>
            <button onClick={() => change({ date: today(zone) })}>Today</button>
          </div>
          <label className="av-go-date">
            <CalendarDays />
            {spanLabel(days, view)}
            <input
              type="date"
              aria-label="Go to date"
              min="2000-01-01"
              max="2099-12-31"
              value={date}
              onChange={(e) => {
                if (validDay(e.target.value)) change({ date: e.target.value });
              }}
            />
          </label>
        </div>
        <div className="av-actions">
          <button
            type="button"
            onClick={() =>
              offer({
                date: date < today(zone) || date > dayAt(today(zone), 730) ? today(zone) : date,
              })
            }
          >
            <CalendarPlus />
            Offer times
          </button>
          <BookingLinkFilter
            label="Calendar link"
            data={{
              ...data,
              events: [
                ...data.events,
                ...data.links.filter(
                  (e) => e.id === view.link && !data.events.some((r) => r.id === e.id),
                ),
              ],
            }}
            selected={view.link ? [view.link] : []}
            change={(value) => change({ link: value[0] ?? "" })}
          />
          <Segments
            label="Calendar range"
            value={span}
            choose={(span: CalendarSpan) => change({ span })}
            values={[
              ["Day", "Day"],
              ["Week", "Week"],
              ["Month", "Month"],
            ]}
          />
        </div>
      </div>
      <div className="av-actions av-book-count">
        <small role="status">
          {loading
            ? "Checking bookings…"
            : count + (count === 1 ? " booking" : " bookings") + " in view"}{" "}
          · {zone.replaceAll("_", " ")}
        </small>
        <label className="av-check">
          <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />
          Show busy times
        </label>
        <label className="av-check">
          <input
            type="checkbox"
            checked={view.cancelled}
            onChange={(e) => change({ cancelled: e.target.checked })}
          />
          Include canceled and declined
        </label>
      </div>
      {overlay && periods.error && (
        <div className="av-actions">
          <p role="alert">Busy times unavailable. {periods.error}</p>
          <button onClick={periods.refresh}>Retry</button>
        </div>
      )}
      {overlay && periods.data && <SnapshotNotice agenda={periods.data} />}
      <OverlapList rows={warnings} zone={zone} select={select} />
      {block && (
        <BlockDetails block={block} zone={zone} data={data} close={() => inspect(undefined)} />
      )}
      {loading ? null : span === "Month" ? (
        <Month {...props} date={date} />
      ) : (
        <TimedBookings
          links={new Map(data.links.map((e) => [e.id, e]))}
          review={review}
          offer={offer}
          key={days[0] + span + view.link + String(overlay) + String(!!periods.data)}
          {...props}
        />
      )}
      {saved && (
        <div className="av-actions av-confirmed-move">
          <span role="status">
            Moved {saved.title} to {rangeLabel(saved.start, saved.end, zone, h24)}. No message sent.
          </span>
          <button onClick={() => select(saved.uid)}>View booking</button>
          <button className="quiet" onClick={() => acknowledge(undefined)}>
            Dismiss
          </button>
        </div>
      )}
      {draft && (
        <MoveReview
          draft={draft}
          data={data}
          close={() => review(undefined)}
          refresh={({ start, end, uid, title, version }) => {
            acknowledge({ start, end, uid, title, version });
            const d = dateIn(start, zone);
            if (!days.includes(d)) change({ date: d });
            refresh();
          }}
        />
      )}
      {agenda && (
        <Modal title={dayLabel(agenda, "full")} close={() => show("")}>
          <div className="av-stack">
            {!combined.get(agenda)?.length && <p>No bookings or busy times on this date.</p>}
            {combined.get(agenda)?.map((b) => (
              <button
                key={b.uid}
                className="av-item"
                onClick={() => {
                  show("");
                  choose(b.uid);
                }}
              >
                <div className="av-item-body">
                  <strong>{caption(b)}</strong>
                  <small>
                    {clock(b.start, zone, h24, true)} – {clock(b.end, zone, h24, true)} ·{" "}
                    {"kind" in b ? blockLabels[b.kind] : b.status}
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
