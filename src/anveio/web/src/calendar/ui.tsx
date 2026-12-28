import { initial } from "./clipText";
import { adjacentDate } from "./calendarNavigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Copy,
  Globe2,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { dayLabel, monthAt, monthGrid, today, weekdays, weekStartIndex } from "./time";
import { searchZones } from "./zoneNames";

export function Brand() {
  return (
    <span className="av-brand">
      <img alt="" width="24" height="24" src="/deck/favicon.svg" />
      Anveio
    </span>
  );
}
export function Avatar({
  name,
  url,
  decorative = true,
}: {
  name: string;
  url?: string | undefined;
  decorative?: boolean;
}) {
  const [failed, broken] = useState<string>();
  return (
    <span className="av-avatar" aria-hidden={decorative}>
      {url && url !== failed ? (
        <img alt="" src={url} onError={() => broken(url)} />
      ) : (
        name.trim().split(/\s+/).map(initial).slice(0, 2).join("").toUpperCase()
      )}
    </span>
  );
}
export function Loading() {
  return (
    <div className="av-loading" role="status">
      <LoaderCircle className="spin" />
      Loading calendar…
    </div>
  );
}
export function ErrorLine({ children }: { children: ReactNode }) {
  return children ? (
    <p className="av-error" role="alert">
      {children}
    </p>
  ) : null;
}
export function PageError({
  error,
  reload,
  heading = "Calendar unavailable",
}: {
  error: string;
  reload?: () => void;
  heading?: string | undefined;
}) {
  return (
    <main className="av-center">
      <div className="av-surface av-empty">
        <Brand />
        <h1>{heading}</h1>
        <p role="alert">{error}</p>
        {reload && <button onClick={reload}>Try again</button>}
      </div>
    </main>
  );
}
export function Title({
  heading,
  sub,
  children,
}: {
  heading: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <header className="av-heading">
      <div>
        <h1>{heading}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="av-actions">{children}</div>
    </header>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  dismissOutside = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  dismissOutside?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  function backdrop(e: {
    target: EventTarget;
    currentTarget: HTMLDialogElement;
    clientX: number;
    clientY: number;
  }) {
    const box = e.currentTarget.getBoundingClientRect();
    return (
      e.target === e.currentTarget &&
      (e.clientX < box.left ||
        e.clientX >= box.right ||
        e.clientY < box.top ||
        e.clientY >= box.bottom)
    );
  }
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={wide ? "av-modal wide" : "av-modal"}
      ref={ref}
      aria-labelledby={id}
      onPointerDown={(e) => {
        outside.current = dismissOutside && e.button === 0 && backdrop(e);
      }}
      onPointerCancel={() => {
        outside.current = false;
      }}
      onClick={(e) => {
        if (outside.current && backdrop(e)) close();
        outside.current = false;
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="av-row">
        <h2 id={id}>{title}</h2>
        <button type="button" className="av-icon quiet" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function CopyButton({
  text,
  html,
  label = "Copy link",
  compact = false,
}: {
  text: string;
  html?: string;
  label?: string;
  compact?: boolean;
}) {
  const [state, set] = useState("");
  const [fallback, open] = useState(false);
  useEffect(() => {
    if (!state) return;
    const t = setTimeout(() => set(""), 2200);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <>
      <button
        type="button"
        className={compact ? "av-icon" : ""}
        title={state || label}
        aria-label={state || label}
        onClick={async () => {
          try {
            if (html && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write)
              await navigator.clipboard.write([
                new ClipboardItem({
                  "text/html": new Blob([html], { type: "text/html" }),
                  "text/plain": new Blob([text], { type: "text/plain" }),
                }),
              ]);
            else await navigator.clipboard.writeText(text);
            set("Copied");
          } catch {
            open(true);
          }
        }}
      >
        {state ? <Check /> : <Copy />}
        {!compact && (state || label)}
      </button>
      <span className="visually-hidden" role="status">
        {state}
      </span>
      {fallback && (
        <Modal title={label} close={() => open(false)}>
          <textarea
            aria-label="Select and copy"
            value={text}
            readOnly
            onFocus={(e) => e.currentTarget.select()}
            autoFocus
          />
        </Modal>
      )}
    </>
  );
}
export function OpenLink({
  href,
  label = "Preview",
  compact = false,
}: {
  href: string;
  label?: string;
  compact?: boolean;
}) {
  return (
    <a
      className={compact ? "av-btn av-icon" : "av-btn"}
      title={label}
      aria-label={label}
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      <ArrowUpRight />
      {!compact && label}
    </a>
  );
}
export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="av-switch">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
export function Segments<T extends string>({
  label,
  values,
  value,
  choose,
}: {
  label: string;
  values: readonly (readonly [T, ReactNode])[];
  value: T;
  choose: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="av-segments">
      {values.map(([key, child]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === value}
          title={key}
          onClick={() => choose(key)}
        >
          {child}
        </button>
      ))}
    </div>
  );
}
export function TimeFormat({ h24, set }: { h24: boolean; set: (v: boolean) => void }) {
  return (
    <Segments
      label="Time format"
      values={[
        ["12h", "12h"],
        ["24h", "24h"],
      ]}
      value={h24 ? "24h" : "12h"}
      choose={(v) => set(v === "24h")}
    />
  );
}
export function Zone({
  value,
  choose,
  locked = false,
}: {
  value: string;
  choose: (t: string) => void;
  locked?: boolean;
}) {
  const [show, set] = useState(false);
  const [filter, search] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const previous = useRef(false);
  useEffect(() => {
    if (!show && previous.current) trigger.current?.focus();
    previous.current = show;
  }, [show]);
  const shown = searchZones(filter, value);
  return (
    <div className="av-zone">
      <button
        className="quiet"
        type="button"
        ref={trigger}
        aria-label={"Time zone, " + value}
        disabled={locked}
        onClick={() => {
          set(true);
          search("");
        }}
      >
        <Globe2 />
        <span>{value.replaceAll("_", " ")}</span>
        {!locked && <ChevronsUpDown />}
      </button>
      {show && (
        <Modal dismissOutside title="Time zone" close={() => set(false)}>
          <div className="av-search">
            <Search />
            <input
              type="search"
              aria-label="Search time zones"
              placeholder="Search cities or regions"
              autoFocus
              value={filter}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (shown.length === 1) {
                    choose(shown[0]!);
                    set(false);
                  }
                }
              }}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <div className="av-zone-list">
            {shown.map((z) => (
              <button
                type="button"
                key={z}
                className="quiet"
                onClick={() => {
                  choose(z);
                  set(false);
                }}
              >
                {z.replaceAll("_", " ")}
                {z === value && <Check />}
              </button>
            ))}
            {!shown.length && <p>No zones found</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}
export function Month({
  date,
  month,
  move,
  pick,
  enabled,
  marked,
  closed,
  selected,
  zone,
  weekStart = "Sunday",
  min,
  max,
}: {
  date: string;
  month: string;
  move: (s: string) => void;
  pick: (s: string) => void;
  enabled: (s: string) => boolean;
  marked?: (s: string) => boolean;
  closed?: (date: string) => { icon: string; label: string } | undefined;
  selected?: (s: string) => boolean;
  zone: string;
  weekStart?: string;
  min?: string;
  max?: string;
}) {
  const first = monthAt(month);
  const dow = weekStartIndex(weekStart);
  const current = today(zone);
  const { dates, offset } = monthGrid(first, current, weekStart);
  const heading = useId();
  const help = useId();
  const grid = useRef<HTMLDivElement>(null);
  const nextFocus = useRef("");
  const [cursor, setCursor] = useState("");
  const cells = dates.map((day) => ({
    day,
    active: selected ? selected(day) : day === date,
    available: enabled(day),
  }));
  const open = cells.filter((c) => c.available);
  const entry = open.find((c) => c.day === cursor) ?? open.find((c) => c.active) ?? open[0];
  const rows = Array.from({ length: Math.ceil((offset + dates.length) / 7) }, (_, row) =>
    cells.slice(Math.max(0, row * 7 - offset), (row + 1) * 7 - offset),
  );
  function navigate(e: KeyboardEvent<HTMLButtonElement>, day: string) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const to = adjacentDate(
      day,
      e.key,
      e.shiftKey,
      dow,
      min ?? dates[0]!,
      max ?? dates.at(-1)!,
      enabled,
    );
    if (to === undefined) return;
    e.preventDefault();
    if (!to || to === day) return;
    nextFocus.current = to;
    if (!dates.includes(to)) move(monthAt(to));
    setCursor(to);
  }
  useLayoutEffect(() => {
    if (!nextFocus.current) return;
    const target = nextFocus.current;
    nextFocus.current = "";
    grid.current?.querySelector<HTMLButtonElement>('[data-day="' + target + '"]')?.focus();
  });

  return (
    <section className="av-month" aria-label="Calendar">
      <div className="av-row">
        <h2 id={heading} aria-live="polite">
          {dayLabel(first, "month")}
        </h2>
        <div className="av-actions">
          <button
            type="button"
            className="av-icon quiet"
            aria-label="Previous month"
            disabled={!!min && first <= monthAt(min)}
            onClick={() => move(monthAt(first, -1))}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="av-icon quiet"
            aria-label="Next month"
            disabled={!!max && first >= monthAt(max)}
            onClick={() => move(monthAt(first, 1))}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <p className="av-visually-hidden" id={help}>
        Use arrow keys to move between available dates. Home and End move within a week. Page Up and
        Page Down change months. Press Enter to choose.
      </p>
      <div
        className="av-grid"
        ref={grid}
        role="grid"
        aria-labelledby={heading}
        aria-describedby={help}
        aria-multiselectable={!!selected}
      >
        <div role="row">
          {Array.from({ length: 7 }, (_, i) => {
            const name = weekdays[(i + dow) % 7]!;
            return (
              <span role="columnheader" aria-label={name} key={name}>
                {name.slice(0, 3)}
              </span>
            );
          })}
        </div>
        {rows.map((row, index) => (
          <div role="row" key={row[0]!.day}>
            {index === 0 && Array.from({ length: offset }, (_, i) => <i role="gridcell" key={i} />)}
            {row.map(({ day, active, available }) => {
              const notice = available ? undefined : closed?.(day);
              const nextMonth = day.endsWith("-01") && day !== first;
              return (
                <div key={day} role="gridcell" aria-selected={active}>
                  <button
                    type="button"
                    data-day={day}
                    tabIndex={day === entry?.day ? 0 : -1}
                    className={(day === current ? "today " : "") + (marked?.(day) ? "marked" : "")}
                    aria-label={
                      notice
                        ? dayLabel(day, "full") + ", " + notice.label
                        : nextMonth
                          ? dayLabel(day) + ", " + day.slice(0, 4)
                          : dayLabel(day, "full")
                    }
                    aria-current={day === current ? "date" : undefined}
                    aria-pressed={active}
                    disabled={!available}
                    onFocus={() => setCursor(day)}
                    onKeyDown={(e) => navigate(e, day)}
                    onClick={() => {
                      if (monthAt(day) !== first && grid.current?.contains(document.activeElement))
                        nextFocus.current = day;
                      setCursor(day);
                      pick(day);
                    }}
                  >
                    {nextMonth && (
                      <small className="av-month-break">
                        {dayLabel(day, "month").slice(0, 3)}{" "}
                      </small>
                    )}
                    {notice ? (
                      <span aria-hidden="true" className="av-closed-icon">
                        {notice.icon}
                      </span>
                    ) : (
                      Number(day.slice(-2))
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
