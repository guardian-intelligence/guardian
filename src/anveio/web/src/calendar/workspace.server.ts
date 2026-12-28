import { reportIndex, reportView } from "./reportView.server";
import { alternativesFor } from "./alternatives";
import { reviewAbsence } from "./absence.server";
import { bookingIndex, bookingResults } from "./bookingViews.server";
import { createHash } from "node:crypto";
import {
  active,
  distinctTags,
  linkQuery,
  quickSearchSchema,
  type QuickMatches,
  tagKey,
  timeOffReviewSchema,
  type AvailabilityView,
  type CalendarSourcesView,
  type PreferencesView,
  type CalendarState,
  type AppointmentView,
  type HomeView,
  type LinksView,
  type LinkEditorView,
  type EventType,
  type Status,
} from "./model";
import { invalid, requireValue, parse } from "./errors";
import { deadline } from "./deadline";
import { unknown, type Call } from "./request";
import { dateIn, iso } from "./time";
import { travelPlan } from "./travel.server";
import { dashboard } from "./reports";
import { pendingProposals } from "./proposals.server";
import { setupDetails } from "./onboarding.server";
import { canReuse, inviteTemplate } from "./inviteTemplate";
import { draftIndicator } from "./inviteDraft.server";
import { orgTemplate } from "./inviteText";

// A visible booking list can check for changes without repeatedly
// transferring the owner's entire history. Never put names or answers here.
function revision(s: CalendarState, now: number) {
  // The day and the end of a meeting can change Home without any write.
  const at = iso(now);
  const keys = [
    "d/" + s.profile.timeZone + "/" + dateIn(at, s.profile.timeZone),
    "p/" + (s.profile.timeFormat ?? 12) + "/" + s.profile.weekStart,
    ...s.events.map((e) => "e/" + e.id + "/" + e.version),
    ...s.bookings.map((b) => "b/" + b.uid + "/" + b.version + (b.end > at ? "/next" : "/past")),
    ...s.proposals.map(
      (p) => "p/" + p.id + "/" + p.version + "/" + p.starts.filter((t) => t > at).length,
    ),
  ].sort();
  return createHash("sha256").update(keys.join("\n")).digest("base64url");
}

function summary(s: CalendarState, proposals: number) {
  const { name, username, timeZone, theme, weekStart, timeFormat = 12 } = s.profile;
  return {
    profile: {
      name,
      username,
      timeZone,
      theme,
      weekStart,
      timeFormat,
      ...(s.profile.avatarUrl ? { avatarUrl: s.profile.avatarUrl } : {}),
      ...(s.profile.bookingAppearance ? { bookingAppearance: s.profile.bookingAppearance } : {}),
    },
    pending: proposals + s.bookings.filter((b) => b.status === "pending").length,
  };
}

// Listing links never needs guest identities, receipts, meeting locations or
// other private link keys. Project a single status for each used one-off.
function linkList(s: CalendarState, proposals: number, now: number, raw: unknown = {}): LinksView {
  const input = parse(linkQuery, raw);
  const term = tagKey(input.search),
    tag = tagKey(input.tag);
  const current = iso(now);
  const matches = s.events
    .filter((e) => {
      if (tag && !e.tags.some((t) => tagKey(t) === tag)) return false;
      if (term && !tagKey([e.title, e.slug, ...e.tags].join(" ")).includes(term)) return false;
      switch (input.scope) {
        case "all":
          return true;
        case "oneOff":
          return !!e.options;
        case "reusable":
          return !e.options;
        default: {
          const until = deadline(e);
          const open = e.enabled && !e.consumed && (!until || current < until);
          return input.scope === "open" ? open : !open;
        }
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const pageSize = 25;
  const page = Math.min(input.page, Math.max(1, Math.ceil(matches.length / pageSize)));
  const events = matches.slice((page - 1) * pageSize, page * pageSize);
  const used = new Set(events.filter((e) => e.consumed).map((e) => e.id));
  const status = new Map<string, Status>();
  for (const b of s.bookings)
    if (used.has(b.eventTypeId) && !status.has(b.eventTypeId)) status.set(b.eventTypeId, b.status);
  return {
    ...summary(s, proposals),
    view: "links",
    page,
    pageSize,
    total: matches.length,
    tags: distinctTags(s.events.flatMap((e) => e.tags)).sort((a, b) => a.localeCompare(b)),
    teams: s.teams.map(({ id, slug }) => ({ id, slug })),
    services: s.services.map(({ eventTypeId }) => ({ eventTypeId })),
    events: events.map(
      ({
        id,
        teamId,
        slug,
        title,
        color,
        mode,
        timeZone,
        lengthInMinutes,
        createdAt,
        options,
        consumed,
        enabled,
        hidden,
        version,
        tags,
        holdOptions,
        minimumBookingNotice,
        expiresAt,
      }) => {
        const bookingStatus = consumed ? status.get(id) : undefined;
        return {
          id,
          teamId,
          slug,
          title,
          color,
          mode,
          timeZone,
          lengthInMinutes,
          createdAt,
          options,
          consumed,
          enabled,
          hidden,
          version,
          tags,
          holdOptions,
          minimumBookingNotice,
          expiresAt,
          ...(bookingStatus ? { bookingStatus } : {}),
        };
      },
    ),
  };
}
// The new-link dialog can use reusable links as templates. When editing or
// managing a single link, return only the chosen link and its own aliases.
function editor(s: CalendarState, proposals: number, event?: EventType): LinkEditorView {
  return {
    ...summary(s, proposals),
    view: "linkEditor",
    events: event ? [event] : s.events.filter((e) => !e.options),
    inviteRules: s.inviteRules.filter((r) => r.id === orgTemplate || r.id === event?.id),
    services: event ? s.services.filter((row) => row.eventTypeId === event.id) : [],
    links: event ? s.links.filter((row) => row.eventTypeId === event.id) : [],
    teams: s.teams.map(({ id, slug, name, hostIds }) => ({ id, slug, name, hostIds })),
    hosts: s.hosts.map(({ id, name, weight }) => ({ id, name, weight })),
    schedules: s.schedules.map(({ id, name, timeZone, isDefault }) => ({
      id,
      name,
      timeZone,
      isDefault,
    })),
    bookingPools: event
      ? s.bookingPools
          .filter((p) => p.eventTypeIds.includes(event.id))
          .map(({ name, eventTypeIds }) => ({ name, eventTypeIds }))
      : [],
  };
}
function home(s: CalendarState, now: number, proposals: number): HomeView {
  const panel = summary(s, proposals);
  const zone = panel.profile.timeZone;
  const at = iso(now),
    today = dateIn(at, zone);
  const rows = s.bookings
    .filter((b) => active(b) && b.end > at)
    .sort((a, b) => a.start.localeCompare(b.start));
  return {
    ...panel,
    view: "home",
    revision: revision(s, now),
    today: rows.filter((b) => dateIn(b.start, zone) === today).length,
    upcoming: rows.length,
    requests: proposals + rows.filter((b) => b.status === "pending").length,
    links: s.events.filter((e) => !e.options && e.enabled).length,
    next: rows.slice(0, 6).map(({ uid, title, start, end, attendee }) => ({
      uid,
      title,
      start,
      end,
      name: attendee.name,
      guestTimeZone: attendee.timeZone,
    })),
  };
}

// A direct link from a notification, search or the home screen should
// never have to transfer every appointment to open a single review.
function appointment(s: CalendarState, uid: string | null, proposals: number): AppointmentView {
  const b = requireValue(s.bookings.find((row) => row.uid === uid));
  const e = s.events.find((row) => row.id === b.eventTypeId);
  return {
    ...summary(s, proposals),
    view: "appointment",
    booking: b,
    bookings: b.sessionUid
      ? s.bookings
          .filter((row) => row.sessionUid === b.sessionUid)
          .map(
            ({
              uid,
              status,
              seatUid,
              version,
              sessionUid,
              attendee: { name, email, phoneNumber },
            }) => ({
              uid,
              status,
              seatUid,
              version,
              sessionUid,
              attendee: { name, email, phoneNumber },
            }),
          )
      : [],
    events: e ? [e] : [],
    schedules: s.schedules
      .filter((row) => row.isDefault || row.id === e?.scheduleId)
      .map(({ id, isDefault, timeZone }) => ({ id, isDefault, timeZone })),
    hosts: s.hosts
      .filter((row) => e?.hostIds.includes(row.id))
      .map(({ id, name }) => ({ id, name })),
    inviteRules: s.inviteRules.filter((r) => r.id === orgTemplate || r.id === b.eventTypeId),
  };
}

export function isWorkspaceQuery(parts: string[]) {
  return (
    parts.length === 2 &&
    parts[0] === "workspace" &&
    ["links", "bookings", "time-off", "insights", "search"].includes(parts[1] ?? "")
  );
}

export function workspace(s: CalendarState, { parts, q, now, method, body }: Call) {
  if (method === "POST" && parts[1] === "insights") {
    if (q.size) invalid("Send report filters only in the request body.");
    return reportView(s, now, body);
  }
  if (method === "POST" && parts[1] === "time-off") {
    if (q.size) invalid("Send dates only in the request body.");
    const dates = parse(timeOffReviewSchema, body);
    if (dates.end < dates.start) invalid("Choose an end date on or after the first day.");
    if (dates.scheduleId) requireValue(s.schedules.find((row) => row.id === dates.scheduleId));
    return reviewAbsence(s, dates, now);
  }
  if (method === "POST" && parts[1] === "bookings") {
    if (q.size) invalid("Send booking filters only in the request body.");
    return bookingResults(s, now, body);
  }
  if (method === "POST" && parts[1] === "links") {
    if (q.size) invalid("Send link search terms only in the request body.");
    return linkList(s, pendingProposals(s, now).length, now, body);
  }
  const id = parts[1];
  if (id === "revision") return revision(s, now);
  if (method === "POST" && id === "search") {
    if (q.size) invalid("Send search terms only in the request body.");
    return quickMatches(s, tagKey(parse(quickSearchSchema, body).search));
  }
  if (id) return unknown();
  const view = q.get("view");
  if (q.getAll("view").length > 1) invalid("Choose one workspace view.");
  const proposals = pendingProposals(s, now);
  if (view === "insights") {
    if (q.size !== 1) invalid("Choose the report view without extra parameters.");
    return reportIndex(s, summary(s, proposals.length));
  }
  if (view === "availability" || view === "settings" || view === "apps") {
    if (q.size !== 1) invalid("Choose a calendar view without extra parameters.");
    const panel = summary(s, proposals.length);
    if (view === "availability")
      return {
        ...panel,
        view,
        schedules: s.schedules,
        busy: s.busy,
        away: s.away,
      } satisfies AvailabilityView;
    const schedules = s.schedules.map(({ id, name, isDefault, timeZone }) => ({
      id,
      name,
      isDefault,
      timeZone,
    }));
    if (view === "apps") return { ...panel, view, schedules } satisfies CalendarSourcesView;
    return {
      pending: panel.pending,
      profile: s.profile,
      view,
      schedules,
      inviteRules: s.inviteRules.filter((r) => r.id === orgTemplate),
    } satisfies PreferencesView;
  }
  if (view === "bookings") {
    if (q.size !== 1) invalid("Choose the bookings view without extra parameters.");
    return bookingIndex(s, now, proposals, {
      ...summary(s, proposals.length),
      revision: revision(s, now),
    });
  }
  if (view === "home" || view === "appointment") {
    if (
      q.has("template") ||
      q.has("edit") ||
      q.getAll("uid").length !== (view === "appointment" ? 1 : 0)
    )
      invalid("Check the workspace view and booking reference.");
    return view === "home"
      ? home(s, now, proposals.length)
      : appointment(s, q.get("uid"), proposals.length);
  }
  if (view === "links" || view === "linkEditor") {
    if (q.has("template") || q.has("uid") || q.getAll("edit").length > (view === "links" ? 0 : 1))
      invalid("Choose a link view and at most one link to edit.");
    if (view === "links") return linkList(s, proposals.length, now);
    const edit = q.get("edit");
    return editor(
      s,
      proposals.length,
      edit === null ? undefined : requireValue(s.events.find((e) => e.id === edit)),
    );
  }
  if (q.has("uid") || (view !== null && !["composer", "setup", "summary"].includes(view)))
    invalid("Choose a supported workspace view.");
  const editId = q.get("edit");
  const templateId = q.get("template");
  if (
    templateId !== null &&
    (q.get("view") !== "composer" || editId !== null || q.getAll("template").length !== 1)
  )
    invalid("Start a new invitation from one template.");
  const source =
    templateId === null
      ? undefined
      : requireValue(
          s.events.find((e) => e.id === templateId && e.options && e.mode === "personal"),
        );
  if (source && !canReuse(source))
    invalid("This invitation has rules for individual addresses. Start a new invitation.");
  const invite = editId ? requireValue(s.events.find((e) => e.id === editId)) : undefined;
  if (view === "composer" || view === "setup" || view === "summary" || invite?.options) {
    const travel = view === "composer" && s.travelSchedules.length ? travelPlan(s, now) : undefined;
    const defaults =
      view === "composer" && !source && !invite ? s.invitePreferences[0]?.settings : null;
    return {
      ...summary(s, proposals.length),
      ...(invite?.options ? { invite, ...alternativesFor(s, now, invite) } : {}),
      ...(source ? { template: inviteTemplate(source) } : {}),
      ...(defaults ? { defaults } : {}),
      ...(travel?.items.length
        ? {
            travel: {
              dates: travel.items.map(({ startDate, endDate, timeZone }) => ({
                startDate,
                endDate,
                timeZone,
              })),
              ...(travel.currentTimeZone !== travel.baseTimeZone
                ? { current: travel.currentTimeZone }
                : {}),
            },
          }
        : {}),
      ...(view === "composer" && !invite ? draftIndicator(s, now) : {}),
      ...(s.onboarding.length ? { setupComplete: true } : {}),
      ...(view === "setup" ? { setup: setupDetails(s) } : {}),
    };
  }
  if (invite) return editor(s, proposals.length, invite);
  return { ...dashboard(s), proposals, revision: revision(s, now) };
}

// The search dialog shows a small set of both kinds of results. A matching
// address or phone number never has to travel back to the browser.
function quickMatches(s: CalendarState, term: string): QuickMatches {
  const matches = (...fields: (string | undefined)[]) =>
    fields.some((field) => field && tagKey(field).includes(term));
  const links = s.events
    .filter((e) => !e.consumed && matches(e.title, e.slug, ...e.tags))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const bookings = s.bookings
    .filter((b) =>
      matches(
        b.title,
        b.attendee.name,
        b.attendee.email,
        b.attendee.phoneNumber,
        ...(b.tags ?? []),
      ),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.uid.localeCompare(b.uid));
  return {
    totalBookings: bookings.length,
    totalLinks: links.length,
    links: links.slice(0, 8).map(({ id, title, options, lengthInMinutes }) => ({
      id,
      title,
      oneOff: !!options,
      lengthInMinutes,
    })),
    bookings: bookings.slice(0, 8).map(({ uid, title, start, status, attendee }) => ({
      uid,
      title,
      start,
      status,
      name: attendee.name,
    })),
  };
}
