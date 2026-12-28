import { type CalendarState } from "./model";
import { invalid, parse, requireValue } from "./errors";
import { dayAt } from "./time";
import { measure, metricDate, includesMetric } from "./metrics";
import { reportQuery, type ReportIndex } from "./reportView";

export function reportIndex(
  s: CalendarState,
  base: Pick<ReportIndex, "profile" | "pending">,
): ReportIndex {
  const multi = s.teams.length > 0 || s.hosts.length > 0;
  // The limits tab needs every reusable link. Keep a short list of one-off
  // invitations for a personal history and search the others on demand.
  const events =
    multi || s.events.length <= 50
      ? s.events
      : [
          ...s.events.filter((e) => !e.options),
          ...s.events
            .filter((e) => e.options)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
            .slice(0, 25),
        ];
  return {
    ...base,
    view: "insights",
    linkCount: s.events.length,
    events: events.map(({ id, title, mode, teamId, options }) => ({
      id,
      title,
      mode,
      teamId,
      oneOff: !!options,
    })),
    teams: s.teams.map(({ id, name, hostIds, timeZone }) => ({ id, name, hostIds, timeZone })),
    hosts: s.hosts.map(({ id, name }) => ({ id, name })),
  };
}

export function reportView(s: CalendarState, now: number, body: unknown) {
  const query = parse(reportQuery, body);
  const { scope, hostId, eventTypeId, selectedTeamId, startDate, endDate, detail } = query;
  if (startDate > endDate || endDate > dayAt(startDate, 365))
    invalid("Choose a date range of 1 to 366 days.");
  if ((scope === "team") !== !!selectedTeamId) invalid("Select a team only for a team report.");
  if (selectedTeamId) requireValue(s.teams.find((t) => t.id === selectedTeamId));
  if (scope === "user" && hostId && hostId !== "owner")
    invalid("Personal reports use the organizer's bookings.");
  const matching = s.bookings.filter(
    (b) =>
      (scope === "org" ||
        (scope === "user" ? b.hostIds.includes("owner") : b.teamId === selectedTeamId)) &&
      (!eventTypeId || eventTypeId === b.eventTypeId) &&
      (!hostId || b.hostIds.includes(hostId)),
  );
  if (detail) {
    const rows = matching
      .filter((b) => {
        const d = metricDate(b, query);
        return d >= startDate && d <= endDate && includesMetric(b, detail.metric, now);
      })
      .sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid));
    const pageSize = 25;
    const page = Math.min(detail.page, Math.max(1, Math.ceil(rows.length / pageSize)));
    return {
      view: "meetings" as const,
      page,
      pageSize,
      total: rows.length,
      meetings: rows
        .slice((page - 1) * pageSize, page * pageSize)
        .map(({ uid, title, start, end, attendee }) => ({
          uid,
          title,
          start,
          end,
          name: attendee.name,
        })),
    };
  }
  // Keep rows, histories, responses and guest identities on the server.
  const { kpi, series, summary, members } = measure(matching, query, now);
  return {
    view: "report" as const,
    kpi,
    series,
    summary: { titles: summary.titles, averageDuration: summary.averageDuration },
    members: { mostBookings: members.mostBookings },
  };
}
export type PeriodReport = Extract<ReturnType<typeof reportView>, { view: "report" }>;
export type PeriodMeetings = Extract<ReturnType<typeof reportView>, { view: "meetings" }>;
