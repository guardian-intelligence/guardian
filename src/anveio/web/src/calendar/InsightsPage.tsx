import { useOwner24HourTime } from "./ownerClock";
import { useState, useRef, useLayoutEffect } from "react";
import { Download, ChevronRight } from "lucide-react";
import { prefix } from "./model";
import { useData } from "./client";
import { BookingLinkFilter } from "./BookingLinkFilter";
import type { PeriodQuery, ReportIndex } from "./reportView";
import type { PeriodReport, PeriodMeetings } from "./reportView.server";
import { csv } from "./ical";
import { dayAt, dayLabel, today, monthAt, rangeLabel, validDay } from "./time";
import { measureNames, measures, type Metric, type Dimension } from "./metrics";
import { LimitPanel } from "./LimitPanel";
import { ErrorLine, Loading, Segments, Title, Zone } from "./ui";

const dayNames = {
  createdAt: "Date created",
  startTime: "Meeting date",
  updatedAt: "Last updated",
};
const valid = (from: string, to: string) =>
  validDay(from) && validDay(to) && to >= from && to <= dayAt(from, 365);
const dayRange = (from: string, to: string) =>
  dayLabel(from) + (from === to ? "" : " – " + dayLabel(to));

function Related({
  range,
  metric,
  clear,
}: {
  range: PeriodQuery;
  metric: Metric;
  clear: () => void;
}) {
  const h24 = useOwner24HourTime();
  const [page, move] = useState(1);
  const { data, error, refresh } = useData<PeriodMeetings>(
    { path: "workspace/insights", body: { ...range, detail: { metric, page } } },
    true,
  );
  const pages = data ? Math.ceil(data.total / data.pageSize) : 0;
  return (
    <div className="av-stack">
      <div className="av-row">
        <strong>
          {dayRange(range.startDate, range.endDate)}
          {data ? " · " + data.total + (data.total === 1 ? " booking" : " bookings") : ""}
        </strong>
        <button className="quiet" onClick={clear}>
          Clear selection
        </button>
      </div>
      {error ? (
        <div className="av-actions">
          <ErrorLine>{error}</ErrorLine>
          <button onClick={refresh}>Retry</button>
        </div>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="av-rows av-chart-rows">
            {data.meetings.map((b) => (
              <a className="av-item" key={b.uid} href={prefix + "/bookings?uid=" + b.uid}>
                <div className="av-item-body">
                  <strong>
                    {b.title} · {b.name}
                  </strong>
                  <small>{rangeLabel(b.start, b.end, range.timeZone, h24)}</small>
                </div>
                <ChevronRight />
              </a>
            ))}
          </div>
          {pages > 1 && (
            <div className="av-actions end">
              <button disabled={data.page <= 1} onClick={() => move(data.page - 1)}>
                Previous
              </button>
              <span>
                Page {data.page} of {pages}
              </span>
              <button disabled={data.page >= pages} onClick={() => move(data.page + 1)}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Chart({
  result,
  range,
  metric,
}: {
  result: PeriodReport;
  range: PeriodQuery;
  metric: Metric;
}) {
  const { series } = result;
  const [index, pick] = useState<number>();
  const chart = useRef<HTMLDivElement>(null);
  const [columns, resize] = useState(32);
  const [hover, focus] = useState<number>();
  useLayoutEffect(() => {
    const el = chart.current!;
    function update() {
      // Keep every bar wide enough to select, including on a phone.
      const count = Math.min(32, Math.max(1, Math.floor(el.clientWidth / 28)));
      if (count !== columns) {
        resize(count);
        focus(undefined);
        pick(undefined);
      }
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [columns]);
  const size = Math.ceil(series.length / columns);
  const buckets = [];
  for (let i = 0; i < series.length; i += size) {
    const rows = series.slice(i, i + size);
    const start = rows[0]!.date,
      end = rows[rows.length - 1]!.date;
    const value = rows.reduce((sum, r) => sum + r[metric], 0);
    buckets.push({ start, end, value, label: dayRange(start, end) });
  }
  const max = Math.max(...buckets.map((t) => t.value), 1);
  const selected = index !== undefined ? buckets[index] : undefined;
  const top = buckets.reduce((a, b) => (a.value >= b.value ? a : b));
  const info = selected ?? (top.value ? top : undefined);
  const highlight = hover !== undefined ? buckets[hover] : info;
  return (
    <div className="av-surface av-fields av-metric-chart">
      <div className="av-row">
        <h2>{measureNames[metric]}</h2>
        <small>
          {highlight
            ? (selected || hover !== undefined ? "" : "Highest · ") +
              highlight.label +
              " · " +
              highlight.value
            : "No activity"}
        </small>
      </div>
      <div
        className="av-chart"
        ref={chart}
        role="group"
        aria-label={measureNames[metric] + " over time"}
        onMouseLeave={() => focus(undefined)}
      >
        {buckets.map((entry, i) => (
          <button
            key={entry.start}
            aria-pressed={entry === selected}
            title={entry.label + " · " + entry.value}
            aria-label={
              entry.label +
              ", " +
              entry.value +
              " " +
              (entry.value === 1 && metric === "created"
                ? "booking"
                : measureNames[metric].toLowerCase())
            }
            onClick={() => pick(index === i ? undefined : i)}
            onMouseEnter={() => focus(i)}
            onFocus={() => focus(i)}
            onBlur={() => focus(undefined)}
          >
            <span
              style={{ height: entry.value ? Math.max(3, (100 * entry.value) / max) + "%" : "2px" }}
              data-empty={!entry.value}
            />
          </button>
        ))}
      </div>
      <div className="av-row">
        <small>{dayLabel(range.startDate)}</small>
        {size > 1 && <small>{size}-day groups</small>}
        {range.endDate !== range.startDate && <small>{dayLabel(range.endDate)}</small>}
      </div>
      {selected ? (
        <Related
          range={{ ...range, startDate: selected.start, endDate: selected.end }}
          metric={metric}
          clear={() => pick(undefined)}
          key={selected.start}
        />
      ) : (
        <p>
          {result.kpi.empty
            ? "No bookings match this period. Change the dates or filters."
            : "Select a bar to see the bookings behind it."}
        </p>
      )}
    </div>
  );
}
function Breakdown({
  title,
  rows,
}: {
  title: string;
  rows: { id: string; label: string; count: number }[];
}) {
  const max = Math.max(...rows.map((item) => item.count), 1);
  return (
    <section className="av-surface av-fields">
      <h2>{title}</h2>
      {rows.map((item) => (
        <div key={item.id} className="av-bar">
          <span>{item.label}</span>
          <progress aria-label={item.label} value={item.count} max={max} />
          <strong>{item.count}</strong>
        </div>
      ))}
      {!rows.length && <p>No matching bookings.</p>}
    </section>
  );
}
function Results({ range, index }: { range: PeriodQuery; index: ReportIndex }) {
  const [metric, choose] = useState<Metric>("created");
  const {
    data: report,
    error,
    refresh,
  } = useData<PeriodReport>(
    { path: "workspace/insights", body: range },
    true,
    undefined,
    undefined,
    false,
    index,
  );
  if (error)
    return (
      <div className="av-actions">
        <ErrorLine>{error}</ErrorLine>
        <button onClick={refresh}>Retry</button>
      </div>
    );
  if (!report) return <Loading />;
  const { summary, series, kpi } = report;
  const exportFile = csv([
    ["Day", ...measures.map((key) => measureNames[key]), "Average minutes"],
    ...series.map((day) => [
      day.date,
      ...measures.map((key) => String(day[key])),
      String(day.average),
    ]),
  ]);
  const key = JSON.stringify([metric, range]);
  return (
    <>
      <div className="av-row av-report-period">
        <p>
          Compared with {dayRange(kpi.previousRange.startDate, kpi.previousRange.endDate)} ·{" "}
          {dayNames[range.dimension].toLowerCase()}
        </p>
        <a
          className="av-btn"
          download="anveio-insights.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(exportFile)}
        >
          <Download /> Export trends
        </a>
      </div>
      <div className="av-measures" role="group" aria-label="Chart metric">
        {measures.map((k) => {
          const m = kpi[k];
          return (
            <button key={k} aria-pressed={k === metric} onClick={() => choose(k)}>
              <span>{measureNames[k]}</span>
              <strong>{m.count.toLocaleString()}</strong>
              <small>
                {m.deltaPrevious == null
                  ? "Previously 0"
                  : (m.deltaPrevious > 0 ? "+" : "") + m.deltaPrevious + "% · was " + m.previous}
              </small>
            </button>
          );
        })}
      </div>
      <Chart result={report} range={range} metric={metric} key={key} />
      <div className="av-report-blocks">
        <Breakdown
          title="Bookings by host"
          rows={report.members.mostBookings.map((m) => ({
            id: m.userId,
            label: m.user.name,
            count: m.count,
          }))}
        />
        <Breakdown
          title="Accepted by title"
          rows={summary.titles.map(([label, count]) => ({ label, count, id: label }))}
        />
      </div>
      <p>
        Average meeting · {summary.averageDuration} minutes. Accepted meetings include the ones that
        already took place. Attendance is based on organizer records. Each seat has its own booking.
      </p>
    </>
  );
}

function BookingReport({ data }: { data: ReportIndex }) {
  const [zone, setZone] = useState(data.profile.timeZone);
  const current = today(zone);
  const [from, start] = useState(dayAt(current, -29));
  const [to, end] = useState(current);
  const [basis, select] = useState<Dimension>("createdAt");
  const multi = !!data.teams.length || !!data.hosts.length;
  const [scope, scopeBy] = useState(multi ? "org" : "user");
  const [link, filter] = useState("");
  const [host, only] = useState("");
  const team = data.teams.find((t) => t.id === scope);
  const range: PeriodQuery = {
    dimension: basis,
    startDate: from,
    endDate: to,
    timeZone: zone,
    ...(scope === "org" || scope === "user" ? { scope } : { scope: "team", selectedTeamId: scope }),
    ...(link ? { eventTypeId: link } : {}),
    ...(host ? { hostId: host } : {}),
  };
  const links = data.events.filter(
    (e) => scope === "org" || (scope === "user" ? e.mode === "personal" : e.teamId === scope),
  );
  return (
    <>
      <div className="av-surface av-fields">
        <div className="av-actions">
          <button
            onClick={() => {
              start(dayAt(current, -6));
              end(current);
            }}
          >
            Last 7 days
          </button>
          <button
            onClick={() => {
              start(dayAt(current, -29));
              end(current);
            }}
          >
            Last 30 days
          </button>
          <button
            onClick={() => {
              start(monthAt(current));
              end(dayAt(monthAt(current, 1), -1));
            }}
          >
            This month
          </button>
          <button
            onClick={() => {
              select("startTime");
              start(current);
              end(dayAt(current, 29));
            }}
          >
            Next 30 days
          </button>
          <Zone value={zone} choose={setZone} />
        </div>
        <div className="av-report-controls">
          <label>
            Group by
            <select value={basis} onChange={(e) => select(e.target.value as Dimension)}>
              {Object.entries(dayNames).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="date" value={from} onChange={(e) => start(e.target.value)} />
          </label>
          <label>
            Through
            <input type="date" value={to} onChange={(e) => end(e.target.value)} />
          </label>
          {multi && (
            <label>
              Show bookings for
              <select
                value={scope}
                onChange={(e) => {
                  scopeBy(e.target.value);
                  filter("");
                  only("");
                }}
              >
                <option value="org">Entire workspace</option>
                <option value="user">My meetings</option>
                {data.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!multi && data.linkCount > 50 ? (
            <div className="av-stack">
              <span>Link</span>
              <BookingLinkFilter
                label="Link"
                data={data}
                selected={link ? [link] : []}
                change={(ids) => filter(ids[0] ?? "")}
              />
            </div>
          ) : (
            <label>
              Link
              <select value={link} onChange={(e) => filter(e.target.value)}>
                <option value="">All links</option>
                {links.map((e) => (
                  <option value={e.id} key={e.id}>
                    {e.title}
                    {e.teamId && !team
                      ? " · " + data.teams.find((t) => t.id === e.teamId)?.name
                      : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {multi && (
            <label>
              Host
              <select
                value={host}
                onChange={(e) => only(e.target.value)}
                disabled={scope === "user"}
              >
                <option value="">{scope === "user" ? data.profile.name : "All hosts"}</option>
                {scope === "org" && <option value="owner">{data.profile.name}</option>}
                {data.hosts
                  .filter((h) => !team || team.hostIds.includes(h.id))
                  .map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      </div>
      {valid(from, to) ? (
        <Results key={[scope, link, host].join("/")} index={data} range={range} />
      ) : (
        <p role="alert">Choose a date range of 1 to 366 days.</p>
      )}
    </>
  );
}

export function Insights({ data }: { data: ReportIndex }) {
  const [tab, show] = useState<"bookings" | "limits">("bookings");
  return (
    <>
      <Title heading="Insights" sub="Explore bookings and capacity across your workspace.">
        <Segments
          label="Reports"
          values={[
            ["bookings", "Bookings"],
            ["limits", "Booking limits"],
          ]}
          value={tab}
          choose={show}
        />
      </Title>
      <div className="av-stack">
        {tab === "limits" ? <LimitPanel data={data} /> : <BookingReport data={data} />}
      </div>
    </>
  );
}
