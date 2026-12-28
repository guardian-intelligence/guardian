import * as v from "valibot";
import { aliasDetails } from "./aliasState";
import { appearance } from "./appearance";
import { workspace, isWorkspaceQuery } from "./workspace.server";
import {
  active,
  avatarPath,
  personalTags,
  canBookForGuest,
  busySchema,
  hostSchema,
  idSchema,
  limitsSchema,
  privateSchema,
  profileSchema,
  inviteDefaultsSchema,
  scheduleSchema,
  unlimited,
  zoneSchema,
  type CalendarState,
} from "./model";
import { assertOpen, choose, scheduleFor, validateSchedule } from "./availability";
import { currentFields, normalizeFieldInput, modifyFields, eventOutput } from "./questionRoutes";
import { configure, draft, listing } from "./events";
import { previewWeek, suggestTimes } from "./suggestions.server";
import { previewInvite, openInviteChecks, inviteStatus } from "./invitePreview.server";
import { unlist } from "./discover";
import { seatRoutes, sessionSummary } from "./seats";
import { changeBooking } from "./bookings";
import { bookingInsights } from "./bookingInsights";
import { usage } from "./limitUsage";
import { references } from "./bookingActions";
import { hostLinks } from "./hostCalendar";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { insights, listEvents, searchBookings } from "./reports";
import { iso } from "./time";

import { changeLog, inviteTextFor, saveInviteText, workspaceTemplates } from "./inviteText";
import { checkVersion, unknown, paginate, type Call } from "./request";
import { automationRoutes, retireLink } from "./workflows";
import { absenceRoutes } from "./absence.server";
import { checkDestinations } from "./routedHost";
import { routingAdmin } from "./routing";
import { routingStats, routingTrace } from "./routingReports";
import {
  bookForHost,
  overrideHistory,
  reassignmentOptions,
  reassign,
  troubleshoot,
} from "./staffBooking";
import { slots, hostOptions } from "./slotQuery";
import { eventAdmin } from "./gatherings";
import { connectionRoutes } from "./connections";
import { teamRoutes } from "./teams";
import { viewRoutes } from "./views";
import { onboarding } from "./onboarding.server";
import { consumeDraft, draftRequest } from "./inviteDraft.server";
import { ownerActivity } from "./activity.server";
import { travelRoutes } from "./travel.server";
import { contactRoutes } from "./contacts";
function selectDefault(s: CalendarState, id: string) {
  for (const schedule of s.schedules) {
    const selected = schedule.id === id;
    if (schedule.isDefault === selected) continue;
    schedule.isDefault = selected;
    schedule.version = (schedule.version ?? 1) + 1;
  }
}
export function admin(s: CalendarState, req: Call): unknown {
  const { method, parts, q, body, now } = req;
  const [kind = "", id, op, sub] = parts;
  const get = method === "GET",
    create = method === "POST",
    edit = method === "PATCH",
    remove = method === "DELETE";
  if (
    ["workflows", "webhooks", "outbox"].includes(kind) ||
    (kind === "event-types" && op === "webhooks")
  )
    return automationRoutes(s, req);
  if (kind === "bookings" && (id === "with-host" || id === "force")) return bookForHost(s, req);
  if (["calendars", "selected-calendars", "destination-calendars"].includes(kind))
    return connectionRoutes(s, req);
  if (
    kind === "organizations" &&
    id === "local" &&
    op === "calendar-invites" &&
    !sub &&
    (get || edit)
  )
    return workspaceTemplates(s, req);
  if (kind === "teams" || kind === "organizations") return teamRoutes(s, req, admin);
  if (kind === "saved-views") return viewRoutes(s, req);
  if (kind === "routing-forms") return routingAdmin(s, req);
  if (kind === "insights" && id === "routings" && op && !sub && create)
    return routingStats(s, op, body);
  if (kind === "slots" && get && op && !sub) {
    if (id === "host-overrides")
      return { slots: slots(s, req, { hostId: op, force: true, owner: true }) };
    if (id === "with-host") return { slots: slots(s, req, { hostId: op, owner: true }) };
    if (id === "host-override-options") return hostOptions(s, op, q);
  }
  if (kind === "events") return eventAdmin(s, req);
  if (kind === "contacts") return contactRoutes(s, req);
  if (parts.length > 4) return unknown();
  if (kind === "workspace" && !op && (get || (create && isWorkspaceQuery(parts))))
    return workspace(s, req);
  if (kind === "me" && id === "travel-schedules" && !sub) return travelRoutes(s, req);
  if (kind === "me" && !op) {
    if (!id) {
      if (edit) {
        const { defaultScheduleId, previousAvatarUrl, ...changes } = body;
        const next = { ...s.profile, ...changes };
        const current = s.profile.avatarUrl ?? null;
        if (changes.avatarUrl !== undefined) {
          if (changes.avatarUrl !== current) {
            if (previousAvatarUrl !== current)
              fail(412, "outdated", "Your profile photo changed. Reload before replacing it.");
            if (changes.avatarUrl === null) s.profileImages = [];
            else if (
              req.upload?.kind === "avatar" &&
              changes.avatarUrl === avatarPath(req.upload.id)
            )
              s.profileImages = [{ id: req.upload.id }];
            else invalid("Choose a local photo. External images are not supported.");
          }
          if (changes.avatarUrl === null) delete next.avatarUrl;
        } else if (previousAvatarUrl !== undefined) invalid("Include a profile photo change.");
        const profile = parse(profileSchema, next);
        if (!profile.bookingAppearance && s.profile.theme !== profile.theme)
          profile.bookingAppearance = appearance(s.profile);
        if (s.teams.some((t) => t.slug === profile.username))
          conflict("This public address belongs to a team.");
        if (defaultScheduleId !== undefined) {
          const chosen = scheduleFor(s, parse(idSchema, defaultScheduleId));
          selectDefault(s, chosen.id);
        }
        s.profile = profile;
      }
      if (get || edit)
        return {
          ...s.profile,
          timeFormat: s.profile.timeFormat ?? 12,
          defaultScheduleId: scheduleFor(s, null).id,
        };
    }
    if (id === "invite-draft") return draftRequest(s, req);
    if (id === "activity") return ownerActivity(s, req);
    if (id === "onboarding") return onboarding(s, req);
    if (id === "invite-defaults") {
      const { version, settings } = s.invitePreferences[0] ?? { version: 0, settings: null };
      if (get) return { version, settings };
      if (method !== "PUT" && !remove) return unknown();
      checkVersion(req, version);
      const next = {
        version: version + 1,
        settings: remove ? null : parse(inviteDefaultsSchema, body),
      };
      s.invitePreferences = [{ id: "owner", ...next }];
      return next;
    }
    if (id === "booking-limits") {
      if (remove) s.profile.bookingLimitsCount = unlimited();
      else if (edit) {
        const limit = v.optional(
          v.pipe(
            v.nullable(v.number()),
            v.transform((n) => n ?? 0),
          ),
        );
        const input = parse(
          v.strictObject({ perDay: limit, perWeek: limit, perMonth: limit, perYear: limit }),
          body,
        );
        const old = s.profile.bookingLimitsCount;
        s.profile.bookingLimitsCount = parse(limitsSchema, {
          day: input.perDay ?? old.day,
          week: input.perWeek ?? old.week,
          month: input.perMonth ?? old.month,
          year: input.perYear ?? old.year,
        });
      } else if (!get) return unknown();
      const { day, week, month, year } = s.profile.bookingLimitsCount;
      return { perDay: day, perWeek: week, perMonth: month, perYear: year };
    }
  }
  if (kind === "schedules" && !op) {
    const saved =
      id === "default"
        ? scheduleFor(s, null)
        : id
          ? requireValue(s.schedules.find((a) => a.id === id))
          : undefined;
    if (get) return saved ?? s.schedules;
    if (saved) checkVersion(req, saved.version ?? 1);
    if (remove && saved) {
      if (
        saved.isDefault ||
        s.events.some(
          (e) =>
            e.scheduleId === saved.id || e.hostSettings?.some((h) => h.scheduleId === saved.id),
        ) ||
        [...s.busy, ...s.away, ...s.hosts, ...s.calendarSources].some(
          (h) => h.scheduleId === saved.id,
        )
      )
        conflict("This schedule is the default or still in use.");
      s.schedules = s.schedules.filter((x) => x !== saved);
      return { id: saved.id };
    }
    if ((!id && create) || (edit && saved)) {
      const { id: _unused, version: _oldVersion, ...old } = saved ?? { id: "", version: 0 };
      const row = {
        ...parse(scheduleSchema, { ...old, ...body }),
        version: saved ? (saved.version ?? 1) + 1 : 1,
        id: saved?.id ?? crypto.randomUUID(),
      };
      validateSchedule(row);
      if (!row.isDefault && saved?.isDefault) conflict("Choose another default schedule first.");
      if (saved) Object.assign(saved, row);
      else s.schedules.push(row);
      if (row.isDefault) selectDefault(s, row.id);
      return row;
    }
  }
  if (kind === "me" && id === "ooo" && !sub) return absenceRoutes(s, req);
  if ((kind === "busy" || kind === "hosts") && !op) {
    const ref = id;
    const table = kind === "busy" ? s.busy : s.hosts;
    const saved = ref ? requireValue(table.find((item) => item.id === ref)) : undefined;
    if (get) return saved ?? table;
    if (remove && saved) {
      if (
        kind === "hosts" &&
        (s.teams.some((t) => t.hostIds.includes(saved.id)) ||
          s.events.some(
            (e) => e.hostIds.includes(saved.id) || e.fixedHostIds?.includes(saved.id),
          ) ||
          s.bookings.some((b) => active(b) && b.hostIds.includes(saved.id) && b.end > iso(now)))
      )
        conflict("This host is assigned to a meeting.");
      table.splice(
        table.findIndex((item) => item === saved),
        1,
      );
      return { id: ref };
    }
    if ((!saved && create) || (saved && edit)) {
      const { id: _unused, ...old } = saved ?? { id: "" };
      const input = { ...old, ...body };
      const key = ref ?? crypto.randomUUID();
      const row =
        kind === "busy"
          ? { ...parse(busySchema, input), id: key }
          : { ...parse(hostSchema, input), id: key };
      if (row.scheduleId) scheduleFor(s, row.scheduleId);
      if ("start" in row && row.end <= row.start) invalid("Check the start and end.");
      if (saved) Object.assign(saved, row);
      else if ("weight" in row) s.hosts.push(row);
      else s.busy.push(row);
      return row;
    }
  }
  if (kind === "invites" && id === "week" && get && !op) return previewWeek(s, req);
  if (kind === "invites" && id === "suggestions" && get && !op) return suggestTimes(s, req);
  if (kind === "invites" && id === "availability" && get && !sub) {
    if (!op) return previewInvite(s, req);
    if (op === "open") return openInviteChecks(s, now);
    return unknown();
  }
  if (kind === "event-types" || kind === "links" || kind === "invites") {
    if (!id && kind !== "links") {
      if (get)
        return listEvents(
          s,
          q,
          kind === "invites",
          kind === "event-types" && currentFields(req),
        ).map((e) => eventOutput(e, req, s.profile));
      if (create) {
        if (kind === "invites" && !body.options) invalid("Offer one to three times.");
        const { calendarInvites, draftVersion, ...rawInput } = body;
        if (draftVersion !== undefined) {
          if (kind !== "invites") invalid("Publish a personal draft through one-off invitations.");
          consumeDraft(s, draftVersion, now);
        }
        const input = normalizeFieldInput(rawInput, req);
        const row = configure(s, kind === "invites" ? { holdOptions: true, ...input } : input, now);
        if (calendarInvites !== undefined) saveInviteText(s, row, now, calendarInvites, true);
        return eventOutput(row, req, s.profile);
      }
    }
    const e = requireValue(
      s.events.find((e) => e.id === id && (kind !== "invites" || !!e.options)),
    );
    if (op !== "private-links" || !sub) checkVersion(req, e.version);
    if (!op) {
      if (get) return eventOutput(e, req, s.profile);
      if (edit) {
        const { calendarInvites, ...rawInput } = body;
        const input = normalizeFieldInput(rawInput, req);
        // Changing private labels doesn't change the offer a guest saw.
        // Keep active holds and only advance proposals for this exact revision.
        if (Object.hasOwn(input, "tags") && Object.keys(body).length === 1) {
          const names = parse(personalTags, input.tags);
          if (JSON.stringify(names) !== JSON.stringify(e.tags)) {
            for (const p of s.proposals)
              if (!p.decision && p.eventTypeId === e.id && p.linkVersion === e.version)
                p.linkVersion++;
            e.tags = names;
            e.version++;
            changeLog(s, e, now, "updated", ["tags"]);
          }
          return eventOutput(e, req, s.profile);
        }
        // Releasing a hold is independent of revalidating all original
        // options. A guest may already be completing a temporary hold.
        if (e.options && input.holdOptions === false && Object.keys(body).length === 1) {
          if (e.consumed) conflict("This one-off invite has already been used.");
          if (e.holdOptions) {
            e.holdOptions = false;
            e.version++;
            changeLog(s, e, now, "updated", ["holdOptions"]);
          }
          return e;
        }
        // Plain clients can replace a formatted description without
        // accidentally retaining a previous set of links.
        if (input.layouts !== undefined && input.inheritLayouts === undefined && e.inheritLayouts)
          input.inheritLayouts = false;
        const plain =
          Object.hasOwn(input, "description") && !Object.hasOwn(input, "descriptionBlocks");
        const row = configure(
          s,
          { ...draft(e), ...(plain ? { descriptionBlocks: null } : {}), ...input },
          now,
          e,
        );
        if (calendarInvites !== undefined) saveInviteText(s, row, now, calendarInvites, true);
        return eventOutput(row, req, s.profile);
      }
      if (remove) {
        if (s.bookings.some((b) => active(b) && b.eventTypeId === id && b.end > iso(now)))
          conflict("Pause the link or cancel its upcoming bookings before deleting.");
        if (s.bookingPools.some((p) => p.eventTypeIds.includes(e.id)))
          conflict("Remove the link from its booking limit pool first.");
        checkDestinations(s, e, true);
        unlist(s, e.id);
        retireLink(s, e.id, now);
        s.linkChanges = s.linkChanges.filter((x) => x.eventTypeId !== id);
        s.inviteRules = s.inviteRules.filter((x) => x.id !== id);
        s.events = s.events.filter((x) => x !== e);
        s.links = s.links.filter((l) => l.eventTypeId !== id);
        s.reservations = s.reservations.filter((r) => r.eventTypeId !== id);
        return { id };
      }
    }
    if (kind === "invites" && op === "status" && !sub && get) return inviteStatus(s, e, now);
    if (kind === "event-types" && op === "host-booking" && !sub && get) {
      assertOpen(e, undefined, now);
      if (!canBookForGuest(e))
        invalid("Choose a personal link for a single meeting that confirms immediately.");
      return listing(s, e, now);
    }
    if (op === "troubleshoot" && !sub && get) return troubleshoot(s, e, req);
    if (op === "history" && !sub && get)
      return paginate(
        s.linkChanges
          .filter((x) => x.eventTypeId === id)
          .sort((a, b) => b.version - a.version || a.id.localeCompare(b.id)),
        q,
        (x) => x.id,
      );
    if (op === "calendar-invites" && !sub) {
      if (get) return inviteTextFor(s, e.id);
      if (edit) return saveInviteText(s, e, now, body);
    }
    if (op === "scheduling-config" && !sub && get)
      return { eventType: e, schedule: scheduleFor(s, e.scheduleId) };
    if (op === "booking-fields")
      return modifyFields(e, req, (patch) => configure(s, { ...draft(e), ...patch }, now, e));
    if (op === "private-links" && !e.options) {
      const rows = s.links.filter((l) => l.eventTypeId === id);
      if (get && !sub) return rows.map((row) => aliasDetails(e, row, now, req.origin));
      const saved = sub ? requireValue(rows.find((l) => l.id === sub)) : undefined;
      if (saved) checkVersion(req, saved.version ?? 1);
      if (remove && saved) {
        s.links = s.links.filter((l) => l !== saved);
        s.reservations = s.reservations.filter((r) => r.privateLinkId !== saved.id);
        return { id: sub, linkId: sub, message: "Private link deleted." };
      }
      if ((create && !saved) || (edit && saved)) {
        const config = parse(privateSchema, {
          // An expiry alone can permit repeated bookings until it passes.
          // Explicitly picked starts are always limited to one acceptance.
          ...(!saved &&
          req.headers.get("cal-api-version") === "2024-09-04" &&
          body.expiresAt &&
          !body.timeOptions
            ? { maxUsageCount: -1 }
            : {}),
          ...(saved
            ? {
                expiresAt: saved.expiresAt,
                maxUsageCount: saved.maxUsageCount,
                timeOptions: saved.timeOptions,
              }
            : {}),
          ...body,
        });
        if (config.expiresAt && config.expiresAt <= iso(now)) invalid("Choose a future expiry.");
        if (config.timeOptions) {
          assertOpen(e, undefined, now);
          if (saved?.uses) conflict("An invitation that was already used cannot be reopened.");
          const { starts, lengthInMinutes } = config.timeOptions;
          if (config.maxUsageCount !== 1 || e.recurrence)
            invalid("Choose a single-use link for a non-recurring meeting.");
          if (new Set(starts).size !== starts.length) invalid("Choose distinct times.");
          starts.sort();
          for (const time of starts) choose(s, e, now, time, lengthInMinutes);
        }
        const link = {
          ...config,
          id: saved?.id ?? crypto.randomUUID(),
          eventTypeId: e.id,
          uses: saved?.uses ?? 0,
          version: saved ? (saved.version ?? 1) + 1 : 1,
        };
        if (saved) {
          Object.assign(saved, link);
          s.reservations = s.reservations.filter((r) => r.privateLinkId !== saved.id);
        } else s.links.push(link);
        return aliasDetails(e, link, now, req.origin);
      }
    }
  }
  if (kind === "bookings") {
    if (!id && get) return searchBookings(s.bookings, q, now);
    if (
      id === "by-seat" ||
      op === "seats" ||
      (id && s.bookings.some((b) => b.sessionUid === id)) ||
      body.seatUid !== undefined
    )
      return seatRoutes(s, req);
    const b = requireValue(s.bookings.find((b) => b.uid === id));
    if (b.sessionUid && get && !op) {
      checkVersion(req, b.version);
      const { attendees, occupiedSeats } = sessionSummary(
        s.bookings.filter((o) => o.sessionUid === b.sessionUid),
        b,
      );
      return { ...b, attendees, occupiedSeats };
    }
    checkVersion(req, b.version);
    if (!op && get) return b;
    if (op === "reassign" && create) return reassign(s, b, req, sub);
    if (op === "reassignment-options" && get && !sub) return reassignmentOptions(s, b, req);
    if (op === "availability-overrides" && get && !sub) return overrideHistory(s, b, q);
    if (op === "attendees" && get) {
      const attendees = [
        { ...b.attendee, id: "0", absent: b.absent },
        ...b.guests.map((email, i) => ({
          ...b.guestProfiles?.find((p) => p.email === email),
          email,
          absent: b.absentGuests?.includes(email) ?? false,
          id: String(i + 1),
        })),
      ];
      return sub ? requireValue(attendees.find((a) => a.id === sub)) : attendees;
    }
    if (sub) return unknown();
    if (op === "routing-trace" && get) return routingTrace(s, b);
    if (op === "calendar-links" && get) return hostLinks(s, b);
    if (op === "references" && get) return references(s, b);
    if (op === "attendees" && create)
      return changeBooking(s, b, "guests", { guests: [body] }, now, true);
    if (op && (op === "location" ? edit : create)) return changeBooking(s, b, op, body, now, true);
  }
  if (kind === "insights" && id === "booking-limits" && op === "usage" && create && !sub)
    return usage(s, body, now);
  if (kind === "insights" && id === "bookings" && create && !sub) {
    if (op && Object.keys(body).some((key) => key !== "timeZone"))
      return bookingInsights(s, op, body, now);
    const zone = parse(zoneSchema, body.timeZone ?? s.profile.timeZone);
    const report = insights(s.bookings, zone);
    if (op === "kpi-stats") return report;
    if (op === "event-trends") return report.trends;
    if (op === "average-duration") return report.averageDuration;
    if (op === "members") return report.members;
  }
  return unknown();
}
