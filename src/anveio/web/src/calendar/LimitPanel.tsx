import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReportIndex } from "./reportView";
import { intervals, capNames } from "./teamModel";
import { api, message } from "./client";
import type { Breakdown, UsageReport } from "./limitUsage";
import { dayAt, today, validDay } from "./time";
import { ErrorLine, Loading } from "./ui";

function UsageBlock({
  title,
  values,
  zone,
  minutes = false,
}: {
  title: string;
  values: Breakdown;
  zone: string;
  minutes?: boolean;
}) {
  const visible = intervals.filter((k) => values[k]);
  return (
    <section className="av-usage">
      <div className="av-row">
        <strong>{title}</strong>
        <small>{zone.replaceAll("_", " ")}</small>
      </div>
      {!visible.length ? (
        <p>No {minutes ? "minute" : "booking"} limits configured.</p>
      ) : (
        visible.map((key) => {
          const u = values[key]!;
          const unit = minutes ? " min" : "";
          return (
            <div className="av-usage-row" key={key}>
              <div>
                <strong>Per {capNames[key]}</strong>
                <small>
                  {u.periodStart}
                  {u.periodEnd !== u.periodStart ? " – " + u.periodEnd : ""}
                </small>
              </div>
              <div>
                <div className="av-row">
                  <span>
                    {u.used} / {u.limit}
                    {unit}
                  </span>
                  <b>{u.remaining} left</b>
                </div>
                <progress
                  aria-label={title + " per " + capNames[key]}
                  value={Math.min(u.used, u.limit)}
                  max={u.limit}
                />
                {!!u.pending && (
                  <small>
                    Includes {u.pending}
                    {unit} pending
                  </small>
                )}
                {u.used > u.limit && (
                  <small>
                    {u.used - u.limit}
                    {unit} over the limit
                  </small>
                )}
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}

export function LimitPanel({ data }: { data: ReportIndex }) {
  const [date, setDate] = useState(today(data.profile.timeZone));
  const [teamId, team] = useState("");
  const [eventId, link] = useState("");
  const [offset, move] = useState(0);
  const [report, set] = useState<UsageReport>();
  const [error, fail] = useState("");
  const [attempt, load] = useState(0);
  const [query, filter] = useState("");
  const limit = 8;
  const roster = data.teams.find((t) => t.id === teamId);
  const links = data.events.filter((e) => !e.oneOff && (e.teamId ?? "") === teamId);
  const event = links.find((e) => e.id === eventId);
  const scope = teamId ? "team" : event && event.mode !== "personal" ? "org" : "user";
  useEffect(() => {
    set(undefined);
    fail("");
    if (!validDay(date)) return;
    const controller = new AbortController();
    const body = {
      scope,
      ...(teamId ? { selectedTeamId: teamId } : {}),
      ...(eventId ? { eventTypeId: eventId } : {}),
      date,
      offset,
      limit,
    };
    api<UsageReport>("insights/booking-limits/usage", {
      body,
      owner: true,
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) set(result);
      })
      .catch((err) => {
        if (!controller.signal.aborted) fail(message(err));
      });
    return () => controller.abort();
  }, [date, teamId, eventId, attempt, offset, scope]);
  const e = report?.eventType;
  const names = query.trim().toLowerCase();
  return (
    <div className="av-stack">
      <div className="av-surface av-fields">
        <div className="av-report-controls">
          <label>
            Limits for
            <select
              value={teamId}
              onChange={(ev) => {
                team(ev.target.value);
                link("");
                move(0);
                filter("");
              }}
            >
              <option value="">{data.profile.name}</option>
              {data.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Booking link
            <select
              value={eventId}
              onChange={(ev) => {
                link(ev.target.value);
                move(0);
                filter("");
              }}
            >
              <option value="">All links</option>
              {links.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Usage date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <div className="av-actions">
          <button
            aria-label="Previous day"
            disabled={!validDay(date)}
            onClick={() => setDate(dayAt(date, -1))}
          >
            <ChevronLeft />
          </button>
          <button onClick={() => setDate(today(roster?.timeZone ?? data.profile.timeZone))}>
            Today
          </button>
          <button
            aria-label="Next day"
            disabled={!validDay(date)}
            onClick={() => setDate(dayAt(date, 1))}
          >
            <ChevronRight />
          </button>
          <button onClick={() => load((x) => x + 1)}>Refresh usage</button>
        </div>
        <p>
          Each limit uses its own time zone. A group meeting counts once, even when several people
          book seats. Pending meetings reserve capacity.
        </p>
      </div>
      <ErrorLine>{validDay(date) ? error : "Choose a date from 2000 through 2099."}</ErrorLine>
      {!error && validDay(date) && !report && <Loading />}
      {report && (
        <>
          {e && (
            <div className="av-surface av-fields">
              <h2>{e.title}</h2>
              <UsageBlock title="Link limits" values={e} zone={e.timeZone} />
              {intervals.some((k) => e.duration[k]) && (
                <UsageBlock title="Meeting time" values={e.duration} zone={e.timeZone} minutes />
              )}
            </div>
          )}
          {report.team && (
            <div className="av-surface av-fields">
              <UsageBlock
                title={report.team.name + " · Team limits"}
                values={report.team}
                zone={report.team.timeZone}
              />
            </div>
          )}
          {report.total === 0 && <p>No hosts assigned yet.</p>}
          {report.users.length > 1 && (
            <label>
              Filter hosts on this page
              <input type="search" value={query} onChange={(e) => filter(e.target.value)} />
            </label>
          )}
          {report.users
            .filter((u) => report.users.length === 1 || u.name.toLowerCase().includes(names))
            .map((user) => (
              <div className="av-surface av-fields" key={user.userUuid}>
                <div className="av-row">
                  <h2>{user.name}</h2>
                  <small>Host</small>
                </div>
                <UsageBlock title="Across links" values={user.user} zone={user.timeZone} />
                {user.binding && (
                  <p>
                    Tightest host or link limit · {user.binding.remaining} remaining per{" "}
                    {capNames[user.binding.limitKey]} (
                    {user.binding.layer === "user" ? "host" : "link"}).
                  </p>
                )}
                {user.pool && (
                  <UsageBlock
                    title={
                      user.pool.name +
                      (user.pool.mode === "SHARED" ? " · Shared pool" : " · Per-link pool")
                    }
                    values={user.pool}
                    zone={user.pool.timeZone}
                  />
                )}
              </div>
            ))}
          {report.total > limit && (
            <div className="av-actions end">
              <button disabled={!offset} onClick={() => move(offset - limit)}>
                Previous
              </button>
              <span>
                {offset + 1}–{offset + report.users.length} of {report.total}
              </span>
              <button
                disabled={offset + limit >= report.total}
                onClick={() => move(offset + limit)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
