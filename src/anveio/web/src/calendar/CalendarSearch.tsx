import { useEffect, useRef, useState } from "react";
import { CalendarDays, Link2, Search, type LucideIcon } from "lucide-react";
import { useData } from "./client";
import { prefix, type QuickMatches } from "./model";
import { clock, dateIn, dayLabel } from "./time";
import { Modal } from "./ui";

type Page = readonly [string, string, LucideIcon];

export function CalendarSearch({
  pages,
  zone,
  h24,
  close,
}: {
  pages: readonly Page[];
  zone: string;
  h24: boolean;
  close: () => void;
}) {
  const [value, set] = useState("");
  const [term, apply] = useState("");
  const query = value.trim();
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const timer = setTimeout(() => apply(query), 150);
    return () => clearTimeout(timer);
  }, [query]);
  const { data, error, refresh } = useData<QuickMatches>(
    query && query === term ? { path: "workspace/search", body: { search: query } } : "",
    true,
  );
  const paths = pages.filter(([, label]) => label.toLowerCase().includes(query.toLowerCase()));
  const entries = paths.map(([key, title, Icon]) => ({ key, title, Icon, detail: "" }));
  for (const link of data?.links ?? [])
    entries.push({
      key: "edit/" + link.id,
      title: link.title,
      Icon: Link2,
      detail:
        (link.oneOff ? "One-off invite" : "Reusable link") + " · " + link.lengthInMinutes + " min",
    });
  for (const b of data?.bookings ?? [])
    entries.push({
      key: "bookings?uid=" + b.uid,
      title: b.name + " · " + b.title,
      Icon: CalendarDays,
      detail:
        dayLabel(dateIn(b.start, zone), "compact") +
        " · " +
        clock(b.start, zone, h24, true) +
        " · " +
        b.status,
    });
  const total = paths.length + (data?.totalLinks ?? 0) + (data?.totalBookings ?? 0);
  const loading = !!query && !error && !data;
  return (
    <Modal title="Search calendar" close={close}>
      <div
        className="av-quick"
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return;
          const links = Array.from(results.current?.querySelectorAll("a") ?? []);
          const index = links.findIndex((item) => item === e.target);
          const typing = e.target === input.current;
          if (!typing && index < 0) return;
          if (e.key === "Enter" && typing) {
            e.preventDefault();
            links[0]?.click();
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = e.key === "ArrowDown" ? index + 1 : typing ? links.length - 1 : index - 1;
            (links[next] ?? input.current)?.focus();
          }
        }}
      >
        <div className="av-search">
          <Search />
          <input
            ref={input}
            placeholder="Find a page, link, or booking"
            aria-label="Search"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={value}
            onChange={(e) => set(e.target.value)}
          />
        </div>
        <small role="status">
          {!query
            ? "Search by title, tag, guest or contact details."
            : loading
              ? "Searching…"
              : error
                ? "Couldn’t search links and bookings."
                : !total
                  ? "No matches. Try a different title or guest."
                  : total > entries.length
                    ? "Showing " +
                      entries.length +
                      " of " +
                      total +
                      " matches. Type more to narrow the list."
                    : total === 1
                      ? "1 match"
                      : total + " matches"}
        </small>
        {error && (
          <button type="button" onClick={refresh}>
            Retry
          </button>
        )}
        <div className="av-zone-list" ref={results} aria-busy={loading}>
          {entries.map(({ key, title, detail, Icon }) => (
            <a key={key} className="av-btn quiet" href={prefix + "/" + key}>
              <Icon />
              <span>
                {title}
                {detail && <small>{detail}</small>}
              </span>
            </a>
          ))}
        </div>
      </div>
    </Modal>
  );
}
