import { pageAttributes } from "./appearance";
import { GuestCalendar, useGuestCalendar } from "./GuestCalendar";
import { localFlag } from "./localComparison";
import { awayOn, labels, symbols } from "./away";
import { pageZone, rememberPageZone, useGuestClock } from "./visitorTime";
import type { PublicSequence } from "./sequenceModel";
import { SequenceBooker } from "./SequenceGuest";
import { DayTimes } from "./DayTimes";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Columns3,
  X,
} from "lucide-react";
import { embedAction } from "./embedding";
import { MeetingSummary, SlotChoice } from "./BookingCard";
import { useData, useTask, useLiveChecks, RequestError } from "./client";
import { type Layout, type Listing, type Slot, type PublicHold, type AbsenceNotice } from "./model";
import {
  clock,
  dateIn,
  dayAt,
  dayLabel,
  deviceZone,
  monthAt,
  iso,
  dayBoundary,
  rangeLabel,
  validDay,
  validZone,
  wall,
} from "./time";
import { Brand, ErrorLine, Loading, Month, PageError, Segments, TimeFormat } from "./ui";
import { useSlotWindow } from "./useSlotWindow";
import { useBookerTools } from "./bookerTools";
import type { Handoff } from "./routingModel";
import { useGuestFields } from "./GuestFields";
import { CountSelect, ReviewRepeats } from "./ReviewRepeats";
import { HeldChoice, useReservation } from "./useReservation";
import { lostClaim, RecoverReceipt } from "./RecoverReceipt";
import { GuestClosure, ChangedInvite, type ClosedLink } from "./GuestClosure";
import { BookForm, type MovingBooking } from "./BookForm";

const SuggestTimes = lazy(() => import("./SuggestTimes"));

function Notices({ items, zone, h24 }: { items: AbsenceNotice[]; zone: string; h24: boolean }) {
  return (
    <section className="av-stack av-public-away" aria-label="Time off" tabIndex={0}>
      {items.map((n, i) => {
        const from = dateIn(n.start, zone),
          last = dateIn(Date.parse(n.end) - 1, zone);
        const allDay =
          dayBoundary(from, zone) === Date.parse(n.start) &&
          dayBoundary(dayAt(last, 1), zone) === Date.parse(n.end);
        return (
          <div key={i}>
            <strong>
              <span aria-hidden="true">{symbols[n.reason]}</span> {labels[n.reason]}
            </strong>
            <small>
              {allDay
                ? dayLabel(from, "compact") +
                  (from === last ? "" : " – " + dayLabel(last, "compact"))
                : rangeLabel(n.start, n.end, zone, h24, "compact")}
            </small>
            {n.note && <p>{n.note}</p>}
          </div>
        );
      })}
    </section>
  );
}
function identity(info: Listing) {
  return info.privateLinkId ? { privateLinkId: info.privateLinkId } : { eventTypeId: info.id };
}
function preferences() {
  const q = new URLSearchParams(location.search);
  const raw = q.get("slot") ?? "";
  const instant = Date.parse(raw);
  const slot =
    validDay(raw.slice(0, 10)) &&
    /T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(raw) &&
    Number.isFinite(instant)
      ? iso(instant)
      : "";
  return {
    zone: q.get("timeZone") ?? q.get("cal.tz") ?? deviceZone(),
    date: q.get("date") ?? "",
    slot,
    badSlot: !!raw && !slot,
    from: q.get("from") ?? "",
    to: q.get("to") ?? "",
    layout: q.get("layout")?.replace("_view", ""),
    duration: Number(q.get("duration")),
  };
}
type CalendarProps = {
  info: Listing;
  handoff?: Handoff;
  existing?: MovingBooking;
  leave?: () => void;
  live?:
    | {
        refresh: () => void;
        stop: () => void;
        disconnected: boolean;
        amended: boolean;
        review: (info: Listing, retain: boolean) => void;
      }
    | undefined;
};
export function PublicLink({ path }: { path: string }) {
  const listingId = new URLSearchParams(location.search).get("listing");
  const source =
    listingId && path.startsWith("public/")
      ? path + "?listing=" + encodeURIComponent(listingId)
      : path;
  const [claim, restore] = useState(() => lostClaim(path));
  const [revision, setRevision] = useState<{ target: string; retainKey: string }>();
  const { data, error, refresh, code, stop, replace } = useData<Listing | PublicSequence>(
    claim ? "" : source,
    false,
    undefined,
    undefined,
    true,
  );
  if (claim)
    return (
      <main className="av-center">
        <RecoverReceipt standalone claim={claim} dismiss={() => restore(undefined)} />
      </main>
    );
  if (error && !data)
    return (
      <PageError
        error={error}
        reload={refresh}
        heading={code === 410 ? "This link is closed" : code === 404 ? "Link not found" : undefined}
      />
    );
  if (!data) return <Loading />;
  if ("kind" in data) return <SequenceBooker info={data} />;
  const target = data.id + "@" + data.version;
  const amended = revision?.target === target;
  // Reuse the form's React state for an explicit, compatible change.
  // The parent keeps just a revision key, never the guest's answers.
  const key = amended ? revision.retainKey : target;
  return (
    <Booker
      key={key}
      info={data}
      live={{
        refresh,
        stop,
        disconnected: !!error,
        amended,
        review: (latest, retain) => {
          const next = latest.id + "@" + latest.version;
          setRevision({ target: next, retainKey: retain ? key : next });
          replace(latest);
        },
      }}
    />
  );
}
export function Booker({ info, existing, leave, handoff, live }: CalendarProps) {
  const [prefs] = useState(preferences);
  const repeating = !!info.recurrence && !existing && info.mode === "personal" && !info.seated;
  const [count, resizeSeries] = useState(info.recurrence?.occurrences ?? 1);
  const [reviewed, acceptDates] = useState("");
  const locked = info.lockTimeZoneToggleOnBookingPage;
  const [zone, setZone] = useState(() =>
    locked
      ? info.timeZone
      : (existing?.attendee.timeZone ??
        pageZone(validZone(prefs.zone) ? prefs.zone : deviceZone())),
  );
  const durations = [...new Set([info.lengthInMinutes, ...info.lengthInMinutesOptions])].sort(
    (a, b) => a - b,
  );
  const requestedDuration = existing?.lengthInMinutes ?? prefs.duration;
  const [duration, setLength] = useState(
    durations.includes(requestedDuration) ? requestedDuration : info.lengthInMinutes,
  );
  const [h24, format] = useGuestClock();
  const [layout, setLayout] = useState<Layout>(
    info.layouts.find((v) => v === prefs.layout) ?? info.layouts[0]!,
  );
  const [selected, pick] = useState(
    Number.isFinite(Date.parse(prefs.slot))
      ? dateIn(prefs.slot, zone)
      : validDay(prefs.date)
        ? prefs.date
        : "",
  );
  const [page, move] = useState("");
  const [choice, choose] = useState<Slot>();
  const [closed, setClosed] = useState<ClosedLink>();
  const [changed, updated] = useState<Listing>();
  const comparison = useGuestCalendar();
  const required = existing ? 0 : (info.bookingProposalCount ?? 0);
  const [picks, setPicks] = useState<Slot[]>([]);
  const selectedStart = (t: Slot) => picks.some((p) => t.start === p.start);
  function removeStart(slot: Slot) {
    setPicks(picks.filter((p) => slot.start !== p.start));
  }
  function next() {
    if (!picks.length || picks.length !== required) return;
    choose(picks[0]);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const form = useGuestFields(info, zone, !!existing, handoff, false, live?.amended);
  const [returning, remember] = useState(false);
  const { run, pending, error, setError } = useTask();
  const query = new URLSearchParams({
    ...identity(info),
    timeZone: zone,
    duration: String(duration),
    format: "range",
  });
  const from = validDay(prefs.from) && prefs.from > info.firstDay ? prefs.from : info.firstDay;
  const to = validDay(prefs.to) && prefs.to < info.lastDay ? prefs.to : info.lastDay;
  if (!info.oneOff) {
    query.set("start", from);
    query.set("end", to < from ? from : to);
  }
  // The private listing already contains all offered instants. Use a single
  // snapshot so title, version, deadlines and options refresh together.
  const direct =
    live && info.oneOff && info.options && !required
      ? { options: info.options, refresh: live.refresh }
      : undefined;
  const slots = useSlotWindow({
    direct,
    query,
    oneOff: info.oneOff,
    zone,
    from,
    to,
    page,
    selected,
    span: layout === "month" ? 1 : layout === "week" ? 7 : 6,
    guest: existing?.receiptId,
    routing: handoff?.id,
    omit: existing?.start,
  });
  const { dates, first: initial, last, viewStart, min, max, month, day, days, times } = slots;
  const current = day ? (days.get(day) ?? []) : [];
  const repeated = useMemo(() => {
    const seen = new Set<string>(),
      duplicates = new Set<string>();
    for (const t of times) {
      const at = wall(t.start, zone);
      const key = at.date + at.time;
      if (seen.has(key)) duplicates.add(key);
      seen.add(key);
    }
    return duplicates;
  }, [times, zone]);
  const triedSlot = useRef(!!live?.amended);
  const [compare, setCompare] = useState(false);
  function acceptHeld(saved: PublicHold) {
    triedSlot.current = true;
    setCompare(false);
    setError("");
    choose({ start: saved.start, end: saved.end });
    if (saved.series) {
      resizeSeries(saved.series.meetings.length);
      acceptDates("");
    }
    setLength((Date.parse(saved.end) - Date.parse(saved.start)) / 60000);
  }
  const reservation = useReservation({
    id: handoff?.id ?? info.id,
    reference: info.id,
    resume: !existing && !required,
    restore(saved) {
      const minutes = (Date.parse(saved.end) - Date.parse(saved.start)) / 60000;
      if (!durations.includes(minutes)) return false;
      if (
        prefs.slot &&
        (!triedSlot.current || compare) &&
        (prefs.slot !== saved.start || (prefs.duration === duration && duration !== minutes))
      ) {
        triedSlot.current = true;
        setCompare(true);
      } else acceptHeld(saved);
      return true;
    },
    missing() {
      triedSlot.current = true;
      setCompare(false);
      choose(undefined);
      remember(true);
      slots.refresh();
      setError("We couldn’t find an active hold. Choose an available time.");
    },
  });
  const stored = !!reservation.checking || compare;
  function holdInput(start: string) {
    return {
      ...identity(info),
      routingFormResponseId: handoff?.id,
      slotStart: start,
      slotDuration: duration,
      ...(repeating ? { recurrenceCount: count } : {}),
    };
  }
  async function reserveTime(slot: Slot) {
    return reservation.place(holdInput(slot.start), info.version);
  }
  function switchTime() {
    void run(async () => {
      live?.stop();
      const saved = await reservation.change(holdInput(prefs.slot), info.version);
      if (saved) {
        acceptHeld(saved);
        embedAction("selected");
      }
    });
  }
  const [suggesting, suggest] = useState(false);
  async function selectSlot(slot: Slot) {
    if (pending || choice || stored || suggesting) return false;
    if (required) {
      if (selectedStart(slot)) return true;
      if (picks.length >= required) return false;
      setPicks([...picks, slot].sort((a, b) => a.start.localeCompare(b.start)));
      setError("");
      embedAction("selected");
      return true;
    }
    let accepted = false;
    await run(async () => {
      // Do not let a slower background response replace the guest's form.
      live?.stop();
      try {
        if (!existing && !(await reserveTime(slot))) return;
      } catch (err) {
        if (err instanceof RequestError) {
          if (live && (err.status === 412 || err.status === 410)) live.refresh();
          else if (err.status === 409) slots.refresh();
        }
        throw err;
      }
      choose(slot);
      embedAction("selected");
      accepted = true;
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    return accepted;
  }
  // Any of these changes invalidates a pending assistant lookup. Do not
  // place a hold on the visitor's old duration, zone, date or series.
  const toolSnapshot = useMemo(() => ({}), [info, days, zone, duration, count, picks, viewStart]);
  useBookerTools({
    info,
    duration,
    zone,
    dates: info.oneOff
      ? [...days.keys()]
      : dates.filter((d) => d >= (layout === "month" ? month : viewStart)),
    snapshot: toolSnapshot,
    lookup: slots.lookup,
    select: selectSlot,
    disabled: !!(choice || existing || stored || comparison.open || suggesting),
    ready: !!slots.data && !pending,
  });
  useEffect(() => {
    if (
      !slots.data ||
      triedSlot.current ||
      (!prefs.slot && !prefs.badSlot) ||
      existing ||
      stored ||
      choice ||
      pending
    )
      return;
    // An email or browser can pre-render a suggested time in a background
    // document. Do not reserve anything until the page becomes visible.
    function followSuggestion() {
      if (
        document.visibilityState !== "visible" ||
        (document as Document & { prerendering?: boolean }).prerendering ||
        triedSlot.current
      )
        return;
      triedSlot.current = true;
      const slot = times.find((t) => t.start === prefs.slot);
      if (slot) void selectSlot(slot);
      else setError("The requested time isn’t available. Choose a different time.");
    }
    followSuggestion();
    document.addEventListener("visibilitychange", followSuggestion);
    document.addEventListener("prerenderingchange", followSuggestion);
    return () => {
      document.removeEventListener("visibilitychange", followSuggestion);
      document.removeEventListener("prerenderingchange", followSuggestion);
    };
  }, [slots.data, stored, choice, pending, times]);
  const refreshPage = live?.refresh;
  const recheck = useCallback(() => {
    if (!info.oneOff) refreshPage?.();
    slots.refresh();
  }, [slots.refresh, refreshPage, info.oneOff]);
  useLiveChecks(
    !choice && !pending && !stored && !picks.length && !suggesting,
    recheck,
    direct ? 20000 : info.absences?.length ? 30000 : 0,
  );
  async function back() {
    await reservation.release();
    acceptDates("");
    setCompare(false);
    choose(undefined);
    remember(true);
    setError("");
    slots.refresh();
  }
  const { hold } = reservation;
  const reviewId = hold?.series ? hold.uid + "@" + hold.holdVersion : "";
  const renew = async () => {
    if (choice) await reserveTime(choice);
  };
  function notice(day: string) {
    const n = info.absences && awayOn(info.absences, day, zone);
    if (!n) return undefined;
    return {
      icon: symbols[n.reason],
      label: n.reason === "unspecified" ? labels.unspecified : "Out of office, " + labels[n.reason],
    };
  }
  function closedIcon(d: string) {
    const n = dates.includes(d) ? undefined : notice(d);
    return n ? (
      <span role="img" aria-label={n.label}>
        {n.icon}
      </span>
    ) : null;
  }
  const summary = (
    <MeetingSummary
      info={info}
      zone={zone}
      h24={h24}
      choice={choice}
      duration={duration}
      existing={!!existing}
      required={required}
      picks={picks}
      durations={durations}
      resize={(n) => {
        setLength(n);
        if (n !== duration) setPicks([]);
      }}
      changeZone={(v) => {
        if (!existing) rememberPageZone(v);
        setZone(v);
        move("");
        pick("");
      }}
    >
      <GuestCalendar
        state={comparison}
        choices={
          required
            ? picks
            : hold?.series
              ? hold.series.meetings.flatMap((m) =>
                  m.start && m.end ? [{ start: m.start, end: m.end }] : [],
                )
              : choice
                ? [choice]
                : []
        }
      />
      {!choice && !!info.absences?.length && (
        <Notices items={info.absences} zone={zone} h24={h24} />
      )}
      {repeating && !choice && (
        <CountSelect
          max={info.recurrence!.occurrences}
          count={count}
          choose={resizeSeries}
          disabled={pending || stored}
        />
      )}
    </MeetingSummary>
  );
  const formatToggle = <TimeFormat h24={h24} set={format} />;
  const grid = (
    <Month
      date={day}
      month={month}
      zone={zone}
      weekStart={info.weekStart}
      min={min}
      max={max}
      enabled={(d) => dates.includes(d)}
      closed={notice}
      move={(m) => {
        move(m);
        pick("");
      }}
      pick={(d) => {
        pick(d);
        move(monthAt(d));
      }}
    />
  );
  function slotButton(t: Slot, showDay = false) {
    return (
      <SlotChoice
        key={t.start}
        slot={t}
        comparison={localFlag(comparison.check, t)}
        zone={zone}
        h24={h24}
        oneOff={info.oneOff}
        showDay={showDay}
        repeated={repeated}
        aria-pressed={required ? selectedStart(t) : undefined}
        disabled={pending || (!!required && picks.length >= required && !selectedStart(t))}
        select={() => (selectedStart(t) ? removeStart(t) : void selectSlot(t))}
      />
    );
  }
  const alternatives = live &&
    !existing &&
    !handoff &&
    info.oneOff &&
    info.mode === "personal" &&
    !info.privateLinkId &&
    !required && (
      <div className="av-ask-times">
        <button
          type="button"
          className="quiet"
          disabled={pending}
          onClick={() => {
            live.stop();
            suggest(true);
          }}
        >
          Suggest other times
        </button>
        {suggesting && (
          <Suspense fallback={<small role="status">Opening suggestions…</small>}>
            <SuggestTimes
              info={info}
              zone={zone}
              h24={h24}
              close={() => {
                suggest(false);
                live.refresh();
              }}
            />
          </Suspense>
        )}
      </div>
    );
  const wide = !choice && !info.oneOff && layout !== "month";
  const span = layout === "week" ? 7 : 6;
  const displayed = Array.from({ length: span }, (_, i) => dayAt(viewStart, i));
  const weekly = useMemo(() => {
    if (!wide || layout !== "week") return [];
    return Array.from({ length: 7 }, (_, i) => {
      const hours = Array.from({ length: 24 }, () => [] as Slot[]);
      for (const t of days.get(dayAt(viewStart, i)) ?? [])
        hours[Number(wall(t.start, zone).time.slice(0, 2))]!.push(t);
      return hours;
    });
  }, [days, viewStart, zone, layout, wide]);
  const counts = Array.from({ length: 24 }, (_, hour) =>
    Math.max(2, ...weekly.map((column) => column[hour]!.length)),
  );
  const weekGrid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!weekly.length || !weekGrid.current) return;
    const firstHour = Array.from({ length: 24 }, (_, i) => i).find((i) =>
      weekly.some((c) => c[i]!.length > 0),
    );
    const row = weekGrid.current.querySelectorAll<HTMLElement>("section:first-child .av-hour")[
      Math.max(0, (firstHour ?? 9) - 1)
    ];
    if (row) weekGrid.current.scrollTop = row.offsetTop - 46;
  }, [weekly]);
  function shift(n: number) {
    const start = dayAt(viewStart, n * span);
    const target =
      n > 0
        ? dates.find((d) => d >= start)
        : (dates.filter((d) => d < viewStart).find((d) => d >= start) ?? initial);
    if (target) {
      pick(target);
      move(monthAt(target));
    }
  }
  const layouts = {
    month: <CalendarDays aria-label="Month" />,
    week: <CalendarRange aria-label="Week" />,
    column: <Columns3 aria-label="Column" />,
  };
  const layoutToggle = info.layouts.length > 1 && (
    <Segments
      label="Booking layout"
      values={info.layouts.map((l) => [l, layouts[l]] as const)}
      value={layout}
      choose={setLayout}
    />
  );
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (live?.amended) reviewHeading.current?.focus();
  }, [live?.amended, info.version]);
  if (closed) return <GuestClosure info={info} status={closed} />;
  if (changed && live)
    return (
      <ChangedInvite
        current={info}
        next={changed}
        filled={form.hasAnswers}
        close={setClosed}
        review={(latest, retain) => {
          reservation.forget();
          triedSlot.current = true;
          setError("");
          choose(undefined);
          updated(undefined);
          remember(retain);
          live.review(latest, retain);
          window.scrollTo({ top: 0, behavior: "instant" });
        }}
      />
    );
  return (
    <main className={"av-visitor" + (wide ? " wide" : "")} {...pageAttributes(info)}>
      <div className="av-topbar">
        {(existing || handoff) && !choice && (
          <button type="button" className="quiet" onClick={leave}>
            <ArrowLeft />
            {existing ? "Return to booking" : "Back to form"}
          </button>
        )}
        {!info.oneOff && !choice && !wide && layoutToggle}
      </div>
      <div
        className={
          "av-surface av-booker " +
          (choice ? "is-form" : info.oneOff ? "is-short" : wide ? "is-wide" : "is-month")
        }
      >
        <div>
          {summary}
          {wide && grid}
        </div>
        {reservation.checking ? (
          reservation.checking
        ) : compare && reservation.hold ? (
          <HeldChoice
            hold={reservation.hold}
            requested={prefs.slot}
            duration={duration}
            zone={zone}
            h24={h24}
            error={error}
            pending={pending}
            resume={() => {
              setCompare(false);
              setError("");
              reservation.recheck();
            }}
            change={switchTime}
            back={() => void run(back)}
          />
        ) : choice && repeating && hold?.series && reviewed !== reviewId ? (
          <ReviewRepeats
            comparison={comparison.check}
            hold={hold}
            max={info.recurrence!.occurrences}
            zone={zone}
            h24={h24}
            back={back}
            adjust={async (body) => {
              const updated = await reservation.adjust(body);
              if (updated?.series) resizeSeries(updated.series.meetings.length);
              return updated;
            }}
            renew={renew}
            next={() => {
              acceptDates(reviewId);
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
          />
        ) : choice ? (
          <BookForm
            closeLink={setClosed}
            updated={updated}
            info={info}
            duration={duration}
            form={form}
            slot={choice}
            proposals={picks}
            hold={reservation.hold}
            existing={existing}
            handoff={handoff}
            renew={renew}
            back={
              hold?.series
                ? async () => {
                    acceptDates("");
                  }
                : back
            }
          />
        ) : slots.error || live?.disconnected ? (
          <section className="av-pad">
            <ErrorLine>
              {slots.error || "We couldn’t refresh the available times. Check your connection."}
            </ErrorLine>
            <button onClick={live?.disconnected ? live.refresh : slots.refresh}>
              Reload times
            </button>
          </section>
        ) : !slots.data && (wide || !slots.dateIndexReady) ? (
          <Loading />
        ) : slots.empty ? (
          <section className="av-pad">
            <h2 ref={reviewHeading} tabIndex={-1}>
              No times available
            </h2>
            <p>
              {existing
                ? "There are no other available times. Your booking is unchanged."
                : "Please check back later or ask the host for more times."}
            </p>
            <button onClick={slots.refresh}>Refresh</button>
            {alternatives}
          </section>
        ) : info.oneOff ? (
          <section className="av-pick av-stack">
            <div className="av-row">
              <h2 ref={reviewHeading} tabIndex={-1}>
                {existing ? "Choose another time" : required ? "Choose times" : "Choose a time"}
              </h2>
              {formatToggle}
            </div>
            <p>Times shown in {zone.replaceAll("_", " ")}.</p>
            {times.map((t) => slotButton(t, true))}
            <ErrorLine>{error}</ErrorLine>
            {error && <button onClick={slots.refresh}>Refresh</button>}
            {alternatives}
          </section>
        ) : !wide ? (
          <>
            {grid}
            <section className="av-time-list">
              <div className="av-row">
                <h2>{day ? dayLabel(day) : "Available times"}</h2>
                {formatToggle}
              </div>
              <ErrorLine>{error}</ErrorLine>
              {!slots.data ? (
                <Loading />
              ) : (
                <DayTimes
                  key={day + "@" + zone}
                  slots={current}
                  zone={zone}
                  h24={h24}
                  render={slotButton}
                />
              )}
            </section>
          </>
        ) : (
          <section className="av-wide-picker">
            <div className="av-row">
              <div className="av-actions">
                <h2>
                  {dayLabel(viewStart)} – {dayLabel(displayed.at(-1)!)}
                </h2>
                <button
                  className="av-icon quiet"
                  aria-label="Previous dates"
                  onClick={() => shift(-1)}
                  disabled={!initial || initial >= viewStart}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="av-icon quiet"
                  aria-label="Next dates"
                  onClick={() => shift(1)}
                  disabled={!last || last <= displayed.at(-1)!}
                >
                  <ChevronRight />
                </button>
              </div>
              <div className="av-actions">
                {formatToggle}
                {layoutToggle}
              </div>
            </div>
            <ErrorLine>{error}</ErrorLine>
            <div ref={weekGrid} className={"av-columns " + layout}>
              {displayed.map((d, index) => (
                <section key={d}>
                  <h3>
                    {dayLabel(d)} {closedIcon(d)}
                  </h3>
                  {layout === "column"
                    ? (days.get(d) ?? []).map((t) => slotButton(t))
                    : Array.from({ length: 24 }, (_, hour) => {
                        const each = weekly[index]![hour]!;
                        return (
                          <div
                            className={"av-hour" + (each.length ? "" : " busy")}
                            key={hour}
                            style={{ minHeight: counts[hour]! * 29 + 8 }}
                          >
                            {each.length ? (
                              each.map((t) => slotButton(t))
                            ) : (
                              <small>
                                {h24
                                  ? String(hour).padStart(2, "0") + ":00"
                                  : (hour % 12 || 12) + (hour < 12 ? "am" : "pm")}
                              </small>
                            )}
                          </div>
                        );
                      })}
                </section>
              ))}
            </div>
          </section>
        )}
      </div>
      {returning && form.hasAnswers && !choice && !stored && (
        <div className="av-actions av-switch-details">
          <small>Your answers are still here if you choose another time.</small>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              form.clear();
              remember(false);
            }}
          >
            Clear answers
          </button>
        </div>
      )}
      {!!required && !choice && !slots.empty && (
        <div className="av-propose av-subgroup">
          <div>
            <strong aria-live="polite">
              Proposed times · {picks.length} of {required}
            </strong>
            <div className="av-actions">
              {picks.map((t) => (
                <button
                  className="av-chip"
                  type="button"
                  aria-label={
                    "Remove " +
                    dayLabel(dateIn(t.start, zone), "compact") +
                    " " +
                    clock(t.start, zone, h24, true)
                  }
                  key={t.start}
                  onClick={() => removeStart(t)}
                >
                  {dayLabel(dateIn(t.start, zone), "compact")} · {clock(t.start, zone, h24, true)}{" "}
                  <X />
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            disabled={picks.length !== required}
            className="primary"
            onClick={next}
          >
            Continue <ChevronRight />
          </button>
        </div>
      )}
      <footer>
        <Brand />
      </footer>
    </main>
  );
}
