// Anveio's personal API. Keep the Cal.com inventory independent from this
// contract. Vitest writes the checked-in JSON only on explicit request.
import { toJsonSchema } from "@valibot/to-json-schema";
import * as m from "../src/calendar/model";
import { descriptionBlocksSchema } from "../src/calendar/description";
import { inviteTextPatch } from "../src/calendar/inviteText";
import { inviteDraftSchema } from "../src/calendar/inviteDraft.server";
import { measures } from "../src/calendar/metrics";
import { reportQuery } from "../src/calendar/reportView";
import { bookingSearch } from "../src/calendar/bookingViews";
import { restrictionLabels } from "../src/calendar/restrictions";

const str = { type: "string" },
  bool = { type: "boolean" };
const id = { ...str, format: "uuid" },
  instant = { ...str, format: "date-time" },
  date = { ...str, format: "date" };
const zone = { ...str, description: "IANA time zone name, for example America/Los_Angeles" };
const integer = (minimum = 0, maximum) => ({
  type: "integer",
  minimum,
  ...(maximum === undefined ? {} : { maximum }),
});
const version = integer(1);
const values = (...items) => ({ ...str, enum: items });
const list = (items, minItems = 0, maxItems) => ({
  type: "array",
  items,
  minItems,
  ...(maxItems === undefined ? {} : { maxItems }),
});
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
});
const input = (properties, required) => ({
  ...object(properties, required),
  additionalProperties: false,
});
const nullable = (schema) => ({ anyOf: [schema, { type: "null" }] });
const ref = (name) => ({ $ref: "#/components/schemas/" + name });
const combine = (...allOf) => ({ allOf });
const without = (fields, ...names) =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)));
const duration = integer(1, 1440);
const status = values("accepted", "pending", "cancelled", "rejected");
const slot = { start: instant, end: instant };
const slotId = { uid: id, ...slot };
const linkSummary = { id, title: str, lengthInMinutes: duration, version };
const description = { type: "string", maxLength: 2000 };

function schema(source) {
  // Runtime-only checks include normalization, IANA names, DST, policy,
  // uniqueness, current availability, shared quotas and conditional questions.
  const { $schema: _dialect, ...result } = toJsonSchema(source, {
    target: "draft-2020-12",
    // A record keyed by a finite list is an object whose named fields
    // are each optional. The converter otherwise rejects this key type.
    overrideSchema: ({ valibotSchema: node }) => {
      if (node.type === "record" && node.key.type === "picklist") {
        const item = schema(node.value);
        return input(Object.fromEntries(node.key.options.map((key) => [key, item])), []);
      }
    },
    ignoreActions: ["trim", "check", "transform", "to_lower_case", "finite"],
  });
  return result;
}
function optional(schema) {
  const fields = structuredClone(schema.properties);
  for (const field of Object.values(fields)) delete field.default;
  return input(fields, []);
}
function personalSchemas() {
  const profile = schema(m.profileSchema);
  const avatar = profile.properties.avatarUrl;
  avatar.description = "The current same-origin WebP profile photo. Absent if no photo is set.";
  const style = profile.properties.bookingAppearance;
  style.description =
    "Public page preferences independent of the dashboard theme. Send the whole object. The first layout is the default. Omit brandColors to restore Anveio colors.";
  style.properties.layouts.uniqueItems = true;
  style.properties.brandColors.description =
    "Use six-digit hex values. Anveio checks a minimum contrast of 4.5 to 1 against text and secondary surfaces.";
  const pageStyle = {
    theme: profile.properties.theme,
    brandColors: style.properties.brandColors,
    cornerStyle: style.properties.cornerStyle,
  };
  const limitKeys = ["perDay", "perWeek", "perMonth", "perYear"];
  const limits = (item) => Object.fromEntries(limitKeys.map((name) => [name, item]));
  profile.properties.timeZone = zone;
  profile.properties.defaultScheduleId = id;
  profile.required.push("defaultScheduleId", "timeFormat");
  const trip = schema(m.tripSchema);
  Object.assign(trip.properties, { timeZone: zone, startDate: date, endDate: nullable(date) });
  const schedule = schema(m.scheduleSchema);
  schedule.properties.timeZone = zone;
  schedule.properties.overrides.items.properties.date = date;
  const busy = schema(m.busySchema),
    away = schema(m.awaySchema);
  away.properties.start = date;
  away.properties.end = date;
  const preferences = schema(m.inviteDefaultsSchema);
  const draft = schema(inviteDraftSchema);
  draft.properties.day = date;
  draft.properties.comparison = nullable(zone);
  draft.properties.invitation.properties.timeZone = zone;
  draft.properties.invitation.properties.options.uniqueItems = true;
  const aliases = schema(m.privateSchema);
  const core = optional(schema(m.eventSchema)).properties;
  core.inheritLayouts.description =
    "New personal links follow bookingAppearance.layouts unless layouts or bookerLayouts is supplied. Set true to resume following. One-off invites always display the selected options.";
  core.layouts.uniqueItems = true;
  const locations = {
    ...list(ref("MeetingPlace"), 0, 6),
    description:
      "Personal meetings only. Leave the plain location blank. Private details are shown only after acceptance. An empty list restores the simple location.",
  };
  const rich = nullable(ref("DescriptionBlocks"));
  core.descriptionBlocks = rich;
  draft.properties.invitation.properties.descriptionBlocks = rich;
  core.locations = locations;
  draft.properties.invitation.properties.locations = locations;
  core.timeZone = zone;
  core.from = nullable(date);
  core.to = nullable(date);
  core.bookingWindow.description =
    "Personal reusable links only. Use one to 61 dates with openings (rolling), one to 366 calendar days, one to 260 weekdays, or two inclusive dates no more than 365 days apart. Disabled removes the cutoff. Null returns to windowDays, from and to.";
  const shared = without(
    core,
    "bookingWindow",
    "mode",
    "teamId",
    "hostIds",
    "fixedHostIds",
    "assignAllTeamMembers",
    "isRRWeightsEnabled",
    "hostSettings",
    "slug",
    "holdOptions",
    "options",
    "recurrence",
    "seats",
    "lengthInMinutesOptions",
    "bookingProposalCount",
    "showOptimizedSlots",
    "onlyShowFirstAvailableSlot",
    "hidden",
  );
  const reusable = without(
    core,
    ...Object.keys(shared),
    "mode",
    "teamId",
    "hostIds",
    "fixedHostIds",
    "assignAllTeamMembers",
    "isRRWeightsEnabled",
    "hostSettings",
    "options",
    "holdOptions",
  );
  const invite = {
    options: {
      ...core.options,
      uniqueItems: true,
      description:
        "Offer one to three distinct future instants on whole minutes. Link creation rechecks all choices.",
    },
    holdOptions: {
      ...bool,
      description:
        "Reserve every offered interval against other Anveio links until selection, pause or expiration. Defaults to true on creation.",
    },
  };
  const extraInput = {
    bookerLayouts: {
      ...schema(m.bookerLayoutsSchema),
      description: "An alternative to layouts. The default must appear in enabledLayouts.",
    },
    calendarInvites: {
      ...schema(inviteTextPatch),
      writeOnly: true,
      description: "Saved separately. Provide host or guest descriptions with an explicit mode.",
    },
  };
  const link = (properties, required) => ({
    ...combine(ref("PersonalSettings"), object({ ...properties, ...extraInput }, [])),
    type: "object",
    unevaluatedProperties: false,
    ...(required ? { required } : {}),
  });
  const selector = [
    { required: ["eventTypeId"] },
    { required: ["privateLinkId"] },
    { required: ["username", "eventTypeSlug"] },
  ];
  const select = (s) => ({
    ...s,
    anyOf: selector,
    description:
      "Identify the link by eventTypeId, privateLinkId or both username and eventTypeSlug. Use privateLinkId for an alias.",
  });
  const restrictions = values(...Object.keys(restrictionLabels));
  const reasons = list(restrictions, 0, restrictions.enum.length);
  const host = { const: "owner", type: "string" };
  const flags = {
    allowConflicts: bool,
    allowBookingOutOfBounds: bool,
    skipBookingLimits: bool,
    expectedOverrides: {
      ...reasons,
      description:
        "Send the exact set reviewed by the organizer, even when empty. A different set rejects the write with 409.",
    },
  };
  const move = input(
    {
      start: instant,
      reschedulingReason: description,
      lengthInMinutes: {
        ...duration,
        description:
          "Optional new length offered by a flexible meeting. Omit to retain the booked length.",
      },
      rescheduleWithSameHost: bool,
    },
    ["start"],
  );
  const booking = select(schema(m.bookSchema));
  booking.properties.location = ref("LocationSelection");
  const attendee = booking.properties.attendee;
  attendee.description =
    "Supply the contact fields requested by the listing. An email is normally required. Phone-only links require a phone number.";
  attendee.properties.timeZone = zone;
  booking.properties.bookingFieldsResponses.maxProperties = 24;
  const proposal = select(
    input(
      {
        ...without(
          booking.properties,
          "start",
          "recurrenceCount",
          "recurrenceStarts",
          "reservationUid",
        ),
        starts: { ...list(instant, 1, 5), uniqueItems: true },
      },
      ["attendee", "starts"],
    ),
  );
  const decision = object(
    {
      receiptId: id,
      title: str,
      organizerName: str,
      version,
      status: values("pending", "confirmed", "declined", "withdrawn", "expired"),
      choices: list(object({ ...slot, available: bool }), 1, 5),
      attendee: ref("Attendee"),
      reason: str,
      bookingReceiptId: id,
      location: str,
    },
    ["receiptId", "title", "organizerName", "version", "status", "choices", "attendee"],
  );
  booking.properties.attendee = ref("Attendee");
  proposal.properties.attendee = ref("Attendee");
  const bookingOutput = {
    ...slotId,
    eventTypeId: id,
    title: str,
    organizerName: str,
    location: str,
    timeZone: zone,
    description: str,
    attendee: ref("Attendee"),
    guests: list(str),
    status,
    version,
    lengthInMinutes: duration,
    receiptId: {
      ...id,
      description: "Private guest receipt. Never put it in a query string, public link or logs.",
    },
    createdAt: instant,
    updatedAt: instant,
  };
  const profilePatch = optional(profile);
  profilePatch.properties.avatarUrl = {
    anyOf: [
      avatar,
      {
        ...str,
        format: "uri",
        maxLength: 54639,
        pattern: "^data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$",
      },
      { type: "null" },
    ],
    description:
      "Send a raster data URL up to 40 KiB decoded to replace the picture, or null to remove it. Supply the previous public path, or null if adding the first picture. Remote URLs are rejected.",
  };
  profilePatch.properties.previousAvatarUrl = nullable(avatar);
  const baseProfile = object(
    {
      bookingAppearance: style,
      avatarUrl: avatar,
      name: str,
      username: str,
      timeZone: zone,
      weekStart: profile.properties.weekStart,
      theme: profile.properties.theme,
    },
    ["name", "username", "timeZone", "weekStart", "theme"],
  );
  const onset = { username: str, completedOnboarding: bool };
  const setup = {
    name: profile.properties.name,
    timeZone: zone,
    scheduleTimeZone: zone,
    availability: schedule.properties.availability,
  };
  const page = object({
    unread: integer(),
    page: version,
    pages: version,
    total: integer(),
    items: list(
      object(
        {
          id,
          version,
          at: instant,
          kind: values("proposal", "booking", "alternatives"),
          eventTypeId: id,
          action: str,
          read: bool,
          title: str,
          name: str,
          status: str,
          start: instant,
          end: instant,
          previousStart: instant,
        },
        ["id", "version", "at", "kind", "action", "read", "title", "name", "status"],
      ),
    ),
  });
  return {
    Failure: object({
      status: { const: "error" },
      error: object({ code: str, message: str, details: {} }, ["code", "message"]),
    }),
    Pagination: object({ totalItems: integer(), hasMore: bool, nextCursor: nullable(str) }),
    Deleted: object({ id }),
    Profile: profile,
    BookingLimits: object(limits(integer(0, 100000))),
    BookingLimitsPatch: input(limits(nullable(integer(0, 100000))), []),
    ZoneResults: { anyOf: [list(zone), list(object({ city: str, timezone: zone }))] },
    ProfilePatch: profilePatch,
    Onboarding: object(onset),
    FinishSetup: {
      ...input(
        {
          username: profile.properties.username,
          completedOnboarding: { const: true },
          setup: input(setup, ["name", "timeZone", "scheduleTimeZone"]),
        },
        [],
      ),
      anyOf: [{ required: ["username"] }, { required: ["completedOnboarding"] }],
      dependentRequired: { setup: ["completedOnboarding"] },
    },
    ReportQuery: schema(reportQuery),
    ReportResults: {
      oneOf: [
        object({
          view: values("report"),
          kpi: object({
            ...Object.fromEntries(
              measures.map((metric) => [
                metric,
                object({
                  count: integer(),
                  previous: integer(),
                  deltaPrevious: nullable({ type: "number" }),
                }),
              ]),
            ),
            empty: bool,
            previousRange: object({ startDate: date, endDate: date }),
          }),
          series: list(
            object({
              date,
              isToday: bool,
              average: { type: "number" },
              ...Object.fromEntries(measures.map((metric) => [metric, integer()])),
            }),
            1,
            366,
          ),
          members: object({
            mostBookings: list(
              object({ userId: str, user: object({ id: str, name: str }), count: integer() }),
            ),
          }),
          summary: object({
            titles: list({
              type: "array",
              prefixItems: [str, integer()],
              items: false,
              minItems: 2,
            }),
            averageDuration: integer(),
          }),
        }),
        object({
          view: values("meetings"),
          page: integer(1),
          pageSize: integer(25, 25),
          total: integer(),
          meetings: list(object({ ...slotId, name: str, title: str }), 0, 25),
        }),
      ],
    },
    QuickSearch: schema(m.quickSearchSchema),
    QuickMatches: object({
      bookings: list(object({ uid: id, title: str, start: instant, status, name: str }), 0, 8),
      links: list(object({ id, title: str, lengthInMinutes: duration, oneOff: bool }), 0, 8),
      totalBookings: integer(),
      totalLinks: integer(),
    }),
    BookingSearch: schema(bookingSearch),
    BookingResults: {
      oneOf: [
        object({
          view: values("list"),
          page: integer(1),
          pageSize: integer(1, 250),
          total: integer(),
          selectedLinks: list(object({ id, title: str })),
          bookings: list(
            object(
              {
                ...slotId,
                title: str,
                name: str,
                guestTimeZone: zone,
                lengthInMinutes: duration,
                status,
                absent: bool,
                createdAt: instant,
                updatedAt: instant,
                tags: list(str),
                location: str,
                contact: str,
                hostNames: list(str),
                rescheduleUntil: instant,
              },
              [
                "uid",
                "start",
                "end",
                "title",
                "lengthInMinutes",
                "status",
                "absent",
                "name",
                "guestTimeZone",
                "createdAt",
                "updatedAt",
              ],
            ),
            0,
            250,
          ),
        }),
        object({
          view: values("calendar"),
          bookings: list(
            object(
              {
                ...slotId,
                title: str,
                eventTypeId: id,
                version,
                hostIds: list(str),
                timeZone: zone,
                status,
                lengthInMinutes: duration,
                attendee: object({ name: str, timeZone: zone }),
                multi: bool,
                timeOptions: object({ starts: list(instant, 1, 3), lengthInMinutes: duration }),
                replacementOptions: list(instant, 1, 3),
              },
              [
                "uid",
                "start",
                "end",
                "title",
                "eventTypeId",
                "version",
                "hostIds",
                "timeZone",
                "status",
                "lengthInMinutes",
                "attendee",
                "multi",
              ],
            ),
          ),
          links: list(
            object(
              {
                ...linkSummary,
                color: str,
                scheduleId: nullable(id),
                teamId: nullable(id),
                enabled: bool,
                mode: values("personal", "roundRobin", "collective"),
                timeZone: zone,
                options: list(instant, 1, 3),
                lengthInMinutesOptions: list(duration),
                hostIds: list(str),
              },
              [
                "id",
                "title",
                "lengthInMinutes",
                "version",
                "color",
                "enabled",
                "mode",
                "lengthInMinutesOptions",
                "hostIds",
              ],
            ),
          ),
        }),
        object({ view: values("export"), total: integer(), csv: str }),
      ],
    },
    LinkQuery: schema(m.linkQuery),
    LinkPage: object({
      view: values("links"),
      page: integer(1),
      pageSize: integer(25, 25),
      total: integer(),
      tags: list(str),
      profile: baseProfile,
      pending: integer(),
      teams: list(object({ id, slug: str })),
      services: list(object({ eventTypeId: id })),
      events: list(
        object(
          {
            ...linkSummary,
            teamId: nullable(id),
            slug: str,
            color: str,
            mode: values("personal", "roundRobin", "collective"),
            timeZone: zone,
            createdAt: instant,
            options: list(instant, 1, 3),
            consumed: bool,
            enabled: bool,
            hidden: bool,
            tags: list(str),
            holdOptions: bool,
            minimumBookingNotice: integer(),
            expiresAt: nullable(instant),
            bookingStatus: status,
          },
          [
            "id",
            "title",
            "slug",
            "lengthInMinutes",
            "version",
            "color",
            "mode",
            "createdAt",
            "consumed",
            "enabled",
            "hidden",
            "tags",
            "holdOptions",
            "minimumBookingNotice",
          ],
        ),
        0,
        25,
      ),
    }),
    Workspace: object(
      {
        profile: baseProfile,
        pending: integer(),
        setupComplete: bool,
        invite: ref("Invite"),
        alternatives: list(ref("SuggestionGroup"), 1, 3),
        defaults: ref("InviteDefaults"),
        savedDraft: object({ version, available: bool }),
        travel: object({ current: zone, dates: list(ref("CreateTrip")) }, ["dates"]),
        template: ref("PersonalSettings"),
        setup: object({
          ...onset,
          name: str,
          version: str,
          timeZone: zone,
          weekStart: str,
          hasLinks: bool,
          imported: integer(),
          liveCheck: bool,
          coverageEnd: nullable(instant),
          schedule: object({
            name: str,
            timeZone: zone,
            overrides: integer(),
            availability: setup.availability,
          }),
        }),
      },
      ["profile", "pending"],
    ),
    DraftContents: draft,
    DraftRecord: object({
      version: integer(),
      draft: nullable(
        object({ contents: ref("DraftContents"), savedAt: instant, deleteAfter: instant }),
      ),
    }),
    InviteDefaults: preferences,
    Preferences: object({ version: integer(), settings: nullable(ref("InviteDefaults")) }),
    Activity: { oneOf: [page, input({ unread: integer() })] },
    Seen: input({ seen: list(input({ id, version }), 1, 50) }),
    Marked: object({ unread: integer(), matched: integer(), skipped: integer() }),
    CreateTrip: trip,
    TripPatch: optional(trip),
    Trip: object({ ...trip.properties, id, version }),
    TravelPlan: object({
      scheduleId: id,
      baseTimeZone: zone,
      currentTimeZone: zone,
      items: list(ref("Trip")),
    }),
    CreateSchedule: schedule,
    SchedulePatch: optional(schedule),
    Schedule: object({ ...schedule.properties, id, version }),
    CreateBusy: busy,
    BusyPatch: optional(busy),
    Busy: object({ ...busy.properties, id }),
    TimeOffDates: schema(m.timeOffReviewSchema),
    TimeOffReview: object({
      revision: { ...str, pattern: "^[A-Za-z0-9_-]{43}$" },
      meetings: list(object({ ...slotId, title: str, name: str })),
      options: list(object({ ...slot, id, title: str })),
    }),
    CreateAbsence: away,
    AbsencePatch: optional(away),
    Absence: object({ ...away.properties, id, version }, [
      "start",
      "end",
      "reason",
      "notes",
      "scheduleId",
      "id",
    ]),
    PersonalSettings: object(shared, []),
    CreateInvite: link(
      {
        ...invite,
        draftVersion: {
          ...version,
          description:
            "When publishing from the saved draft, include its current version to clear exactly that copy on success.",
        },
        holdOptions: { ...invite.holdOptions, default: true },
      },
      ["title", "lengthInMinutes", "options"],
    ),
    InvitePatch: link(invite),
    CreateLink: link(reusable, ["title", "lengthInMinutes"]),
    LinkPatch: link(reusable),
    SavedLink: combine(
      ref("PersonalSettings"),
      object({ ...linkSummary, slug: str, enabled: bool, createdAt: instant, consumed: bool }),
    ),
    Invite: combine(ref("SavedLink"), object(invite)),
    Link: combine(ref("SavedLink"), object(reusable, [])),
    CreateAlias: aliases,
    AliasPatch: optional(aliases),
    Alias: object(
      {
        ...aliases.properties,
        id,
        eventTypeId: id,
        uses: integer(),
        linkId: id,
        usageCount: integer(),
        version,
        bookingUrl: { ...str, format: "uri" },
        isExpired: bool,
      },
      [
        "id",
        "eventTypeId",
        "uses",
        "maxUsageCount",
        "expiresAt",
        "linkId",
        "usageCount",
        "version",
        "bookingUrl",
        "isExpired",
      ],
    ),
    DeletedAlias: object({ id, linkId: id, message: str }),
    Check: object({
      start: instant,
      available: bool,
      withinHours: bool,
      restrictions: list(values(...Object.keys(restrictionLabels))),
    }),
    OpenInvite: object({ id, version, options: list(ref("Check")) }),
    AlternativeInput: schema(m.alternativeTimes),
    SuggestionGroup: object({
      id,
      eventTypeId: id,
      version,
      createdAt: instant,
      starts: list(instant, 1, 3),
      timeZone: zone,
    }),
    SuggestionSaved: object({ received: { const: true } }),
    InviteStatus: combine(
      ref("OpenInvite"),
      object(
        {
          ...linkSummary,
          timeZone: zone,
          holdOptions: bool,
          fixedZone: bool,
          alternatives: list(ref("SuggestionGroup"), 1, 3),
          canReuse: bool,
          deadline: nullable(instant),
          state: values("open", "paused", "expired", "used", "reschedule", ...status.enum),
          booking: object({ ...slotId, name: str, guestTimeZone: zone }),
        },
        [
          "title",
          "lengthInMinutes",
          "timeZone",
          "holdOptions",
          "fixedZone",
          "canReuse",
          "deadline",
          "state",
        ],
      ),
    ),
    Suggestions: object({
      timeZone: zone,
      scheduleTimeZone: zone,
      starts: list(instant),
      recommended: list(instant, 0, 3),
      incomplete: bool,
    }),
    DescriptionBlocks: {
      ...schema(descriptionBlocksSchema),
      description:
        "Structured lines with up to 200 text runs total, including optional HTTPS links. The server derives up to 2,000 characters of plain description from these lines. A plain description patch clears earlier formatting.",
    },
    MeetingPlace: schema(m.placeSchema),
    LocationSelection: {
      ...schema(m.selectionPlaceSchema),
      description:
        "Use the listing type and index. Supply the listing version when choosing among several of the same type without a hold. A guest can only supply details for attendee locations.",
    },
    PublicPlace: input(
      {
        index: integer(0, 5),
        type: values(
          "link",
          "phone",
          "address",
          "custom",
          "attendeePhone",
          "attendeeAddress",
          "attendeeDefined",
        ),
        label: str,
        hidden: bool,
      },
      ["index", "type", "label", "hidden"],
    ),
    Listing: object(
      {
        ...pageStyle,
        avatarUrl: avatar,
        ...linkSummary,
        description: str,
        descriptionBlocks: ref("DescriptionBlocks"),
        organizerName: str,
        slug: str,
        username: str,
        oneOff: bool,
        timeZone: zone,
        location: str,
        locationOptions: list(ref("PublicPlace"), 1, 6),
        allowGuests: bool,
        bookBy: nullable(instant),
        firstDay: date,
        lastDay: date,
        absences: list(object({ ...slot, ...schema(m.noticeSchema).properties }), 1),
        bookingFields: list({ type: "object" }),
        systemFields: list({ type: "object" }),
        layouts: core.layouts,
        confirmationPolicy: core.confirmationPolicy,
        bookingProposalCount: core.bookingProposalCount,
        options: list(ref("Slot"), 0, 3),
        privateLinkId: id,
      },
      [
        "id",
        "version",
        "title",
        "lengthInMinutes",
        "organizerName",
        "oneOff",
        "description",
        "username",
        "slug",
        "timeZone",
        "bookBy",
        "firstDay",
        "lastDay",
        "bookingFields",
        "systemFields",
        "allowGuests",
        "layouts",
        "location",
      ],
    ),
    Directory: object(
      {
        name: str,
        username: str,
        bio: str,
        avatarUrl: avatar,
        ...pageStyle,
        events: list(ref("Listing")),
      },
      ["name", "username", "bio", "theme", "events"],
    ),
    Slot: object(slot),
    Slots: {
      oneOf: [
        list(date),
        {
          type: "object",
          propertyNames: date,
          additionalProperties: list(object(slot, ["start"])),
        },
      ],
    },
    Reserve: select(schema(m.reserveSchema)),
    SeriesReview: object({
      timeZone: zone,
      meetings: list(
        object({
          number: integer(1, 52),
          date,
          time: str,
          held: bool,
          changed: bool,
          start: nullable(instant),
          end: nullable(instant),
        }),
        1,
        52,
      ),
    }),
    SeriesOptions: object({
      occurrence: integer(2, 52),
      day: date,
      from: date,
      to: date,
      times: list(object(slot)),
    }),
    ChangeSeries: {
      oneOf: [
        input({ occurrence: integer(2, 52), start: nullable(instant) }),
        input({ recurrenceCount: integer(1, 52) }),
        input({}),
      ],
    },
    SeriesDate: object({
      ...slotId,
      title: str,
      description: str,
      location: str,
      status,
      updatedAt: instant,
      version,
    }),
    Hold: object(
      {
        ...slotId,
        reference: id,
        reservationUid: id,
        reservationUntil: instant,
        slotStart: instant,
        slotEnd: instant,
        slotDuration: duration,
        reservationDuration: {
          ...integer(1, 10),
          description:
            "Requested minutes. The actual deadline can be earlier. Legacy active holds can omit this field.",
        },
        eventTypeId: {
          ...id,
          description: "Uses the alias ID on a private link, just like reference.",
        },
        holdVersion: version,
        series: ref("SeriesReview"),
        expiresAt: instant,
        serverTime: instant,
      },
      [
        "uid",
        "start",
        "end",
        "reference",
        "reservationUid",
        "reservationUntil",
        "slotStart",
        "slotEnd",
        "slotDuration",
        "eventTypeId",
        "holdVersion",
        "expiresAt",
        "serverTime",
      ],
    ),
    Attendee: attendee,
    Book: booking,
    Booking: object(
      {
        ...bookingOutput,
        tags: {
          ...core.tags,
          description: "Private snapshot of link tags, editable independently by the organizer.",
        },
        replacementOptions: {
          ...list(instant, 1, 3),
          description: "Organizer-only alternatives from the latest one-off rescheduling request.",
        },
        changeRequest: object({
          requestedAt: instant,
          expiresAt: instant,
          reason: str,
          priorStatus: values("accepted", "pending"),
        }),
      },
      Object.keys(bookingOutput),
    ),
    Booked: { oneOf: [ref("Booking"), list(ref("Booking"), 2)] },
    Guest: combine(
      ref("Booking"),
      {
        not: {
          anyOf: [
            { required: ["tags"] },
            { required: ["privateNote"] },
            { required: ["replacementOptions"] },
          ],
        },
      },
      object(
        {
          disableRescheduling: bool,
          disableCancelling: bool,
          cancellationReasonRequired: bool,
          rescheduleBefore: nullable(instant),
          ...pageStyle,
        },
        [
          "disableRescheduling",
          "disableCancelling",
          "cancellationReasonRequired",
          "rescheduleBefore",
        ],
      ),
    ),
    Recovered: object({ receiptId: id, status }),
    Move: move,
    ForceMove: input({ ...move.properties, ...flags }, move.required),
    ForceBook: { ...booking, properties: { ...booking.properties, ...flags } },
    HostOptions: object({
      canChooseHost: bool,
      hosts: list(
        object({ id: host, name: str, username: nullable(str), avatarUrl: nullable(str) }),
        0,
        50,
      ),
      nextCursor: nullable(host),
      defaultHostUserId: nullable(host),
    }),
    HostSlots: object({
      slots: {
        oneOf: [
          list(date),
          {
            type: "object",
            propertyNames: date,
            additionalProperties: list(
              object(
                {
                  ...slot,
                  time: instant,
                  bypassed: bool,
                  overrideReasons: reasons,
                  overrideCalendarProviders: list(str),
                },
                ["start", "time"],
              ),
            ),
          },
        ],
      },
    }),
    Diagnosis: object({
      ...slot,
      available: bool,
      selected: list(host),
      hosts: list(
        object({ id: host, name: str, available: bool, restrictions: reasons, bypassed: reasons }),
      ),
    }),
    Overrides: object({
      items: list(
        object({
          id,
          bookingUid: id,
          actorName: str,
          hostName: str,
          actingAsAdmin: bool,
          restrictions: reasons,
          calendarProviders: list(str),
          createdAt: instant,
          state: values("applied"),
          start: instant,
        }),
        0,
        50,
      ),
      nextCursor: nullable(object({ id, createdAt: instant })),
    }),
    Cancel: input({ cancellationReason: description, cancelSubsequentBookings: bool }, []),
    Reason: input({ reason: description }, []),
    LocationChange: {
      ...schema(m.locationChangeSchema),
      description:
        "Set a concrete location on this booking, or clear it with an empty string. Guest receipts reveal a change only after confirmation. No providers or mail.",
    },
    RequestChange: input(
      {
        rescheduleReason: { ...str, maxLength: 500 },
        options: {
          ...list(instant, 1, 3),
          uniqueItems: true,
          description:
            "Anveio extension for personal one-off invitations. Replace all remaining choices. Use different, future whole minutes, excluding the current start. The original link stays closed.",
        },
      },
      [],
    ),
    Note: input({ note: description }),
    PersonalTags: input({ tags: core.tags }),
    Propose: proposal,
    Proposal: decision,
    ProposalReview: combine(
      ref("Proposal"),
      object({
        id,
        eventTypeId: id,
        createdAt: instant,
        notes: str,
        guests: list(str),
        answers: { type: "object" },
      }),
    ),
    Pick: input({ start: instant }),
  };
}
const owner = [{ OwnerBearer: [] }, { LocalPreview: [] }];
const guest = [{ GuestReceipt: [] }];
const proponent = [{ ProposalReceipt: [] }];
function buildPaths() {
  const paths = {},
    responses = {},
    parameters = {};
  const json = (schema) => ({ "application/json": { schema } });
  const cursor = [
    ["cursor", id],
    ["limit", integer(1, 250)],
  ];
  const param = (key, name, where, schema, required = false, description) => {
    const target = { name, in: where, schema, required, ...(description ? { description } : {}) };
    if (parameters[key] && JSON.stringify(parameters[key]) !== JSON.stringify(target))
      throw new Error("Different definitions of " + key);
    parameters[key] = target;
    return { $ref: "#/components/parameters/" + key };
  };
  const match = param(
    "IfMatch",
    "If-Match",
    "header",
    str,
    false,
    "Use the version read before editing. A stale revision returns 412.",
  );
  const draftMatch = param(
    "DraftVersion",
    "If-Match",
    "header",
    str,
    true,
    "The current response version, including zero on first save. Missing or stale versions return 412.",
  );
  const key = { ...str, pattern: "^[A-Za-z0-9._:-]{16,128}$" };
  const retry = param(
    "Retry",
    "Idempotency-Key",
    "header",
    key,
    false,
    "Generate a unique key per request. Retry the identical request for up to 24 hours. Use UUIDv4 for guest receipt recovery.",
  );
  const attempt = param(
    "Attempt",
    "Idempotency-Key",
    "header",
    key,
    true,
    "The original organizer request key.",
  );
  const randomKey = {
    ...id,
    pattern:
      "^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-4[a-fA-F0-9]{3}-[89aAbB][a-fA-F0-9]{3}-[a-fA-F0-9]{12}$",
  };
  const proof = param(
    "Proof",
    "Idempotency-Key",
    "header",
    randomKey,
    true,
    "The original guest request UUIDv4.",
  );
  const holdKey = param(
    "HoldKey",
    "Idempotency-Key",
    "header",
    randomKey,
    false,
    "A fresh private UUIDv4 for this hold. Retry the same request for up to ten minutes without extending the hold.",
  );
  const held = (required) =>
    param(
      required ? "ReservationProof" : "EnableRecovery",
      "X-Anveio-Reservation",
      "header",
      id,
      required,
      "The original hold UID, matching reservationUid in the booking request.",
    );
  responses.Error = {
    description:
      "Request failed. See error.code and error.message. Examples include 401 for organizer access, 409 for conflicts, 410 for used links, 412 for stale edits, 422 for invalid data and 503 when the calendar is unavailable.",
    content: json(ref("Failure")),
  };
  function add(
    tag,
    method,
    path,
    operationId,
    summary,
    result,
    {
      body,
      headers = [],
      query = [],
      security = owner,
      created = false,
      paged = false,
      description,
    } = {},
  ) {
    const route = "/" + path;
    const params = Array.from(route.matchAll(/\{(\w+)\}/g), ([, name]) =>
      param(
        name + "Path",
        name,
        "path",
        name === "hostUserId" ? values("owner") : name === "slug" || name === "username" ? str : id,
        true,
      ),
    );
    for (const [name, schema, required = false, help] of query) {
      params.push({
        name,
        in: "query",
        schema,
        required,
        ...(schema.type === "array" ? { style: "form", explode: true } : {}),
        ...(help ? { description: help } : {}),
      });
    }
    params.push(...headers);
    function success() {
      if (result === "image/webp")
        return {
          200: {
            description: "Normalized public photo",
            content: { "image/webp": { schema: { type: "string", format: "binary" } } },
          },
        };
      if (result === null) return { 204: { description: "Cleared. No response body." } };
      const array = result.endsWith("[]");
      const name = array ? result.slice(0, -2) : result;
      const key = (paged ? "Paged" : array ? "List" : "") + name;
      responses[key] ??= {
        description: array ? "Results" : "Success",
        content: json(
          object({
            status: { const: "success" },
            data: array ? list(ref(name)) : ref(name),
            ...(paged ? { pagination: ref("Pagination") } : {}),
          }),
        ),
      };
      return { [created ? 201 : 200]: { $ref: "#/components/responses/" + key } };
    }
    const op = {
      operationId,
      summary,
      tags: [tag],
      security,
      ...(description ? { description } : {}),
      ...(params.length ? { parameters: params } : {}),
      ...(body ? { requestBody: { required: true, content: json(ref(body)) } } : {}),
      responses: {
        ...success(),
        default: { $ref: "#/components/responses/Error" },
      },
    };
    (paths[route] ??= {})[method] = op;
  }
  function resource(tag, path, name, noun, { versioned = false, created = true, query = [] } = {}) {
    const item = path + "/{id}";
    const headers = versioned ? [match] : [];
    const oneoff = name === "Invite";
    const review =
      name === "Absence"
        ? [
            param(
              "TimeOffReviewVersion",
              "X-Anveio-Time-Off-Review",
              "header",
              str,
              false,
              "Pass the revision from reviewTimeOff to reject outdated dates or a change in the affected bookings and offers with 409.",
            ),
          ]
        : [];
    const plural = name === "Busy" ? "BusyBlocks" : name + "s";
    add(
      tag,
      "get",
      path,
      "list" + plural,
      "List " + (name === "Absence" ? "periods away" : noun + "s"),
      name + "[]",
      { query },
    );
    add(tag, "post", path, "create" + name, "Create a " + noun, name, {
      created,
      body: "Create" + name,
      headers: oneoff ? [retry] : review,
      ...(oneoff
        ? {
            description:
              "Choose one to three times. Share only /calendar/i/{id}. The first successful booking closes this link, even if it is later cancelled.",
          }
        : {}),
    });
    add(tag, "get", item, "get" + name, "Read a " + noun, name);
    add(tag, "patch", item, "edit" + name, "Update a " + noun, name, {
      body: name + "Patch",
      headers: oneoff ? [match, retry] : [...headers, ...review],
    });
    add(tag, "delete", item, "delete" + name, "Delete a " + noun, "Deleted", { headers });
  }
  const one = "One-off invitations",
    publicTag = "Public booking",
    privateTag = "Guest changes",
    editing = "Manage bookings",
    links = "Reusable links",
    account = "Personal settings",
    hours = "Availability",
    proposal = "Guest proposals";
  const copyPath = "me/invite-draft";
  add(
    one,
    "get",
    copyPath,
    "readDraft",
    "Read the private working draft and revision",
    "DraftRecord",
  );
  add(
    one,
    "put",
    copyPath,
    "saveDraft",
    "Keep one private draft for up to 30 days",
    "DraftRecord",
    {
      headers: [draftMatch],
      body: "DraftContents",
      description:
        "Explicit save only. Draft times do not block other links. Identical retries keep the same revision and deadline.",
    },
  );
  add(one, "delete", copyPath, "deleteDraft", "Discard the private working draft", "DraftRecord", {
    headers: [draftMatch],
  });
  const draft = [
    ["lengthInMinutes", duration, true],
    ["eventTypeId", id, false, "When editing, exclude this invitation's own holds."],
    ["timeZone", zone],
    ["minimumBookingNotice", integer(0, 525600)],
    ["beforeEventBuffer", integer(0, 1440)],
    ["afterEventBuffer", integer(0, 1440)],
  ];
  add(
    one,
    "get",
    "invites/availability",
    "checkTimes",
    "Check draft choices without holding them",
    "Check[]",
    {
      query: [
        ["start", list(instant, 1, 48), true, "Repeat start for each choice."],
        ...draft,
        [
          "bookingUid",
          id,
          false,
          "For a one-off replacement, provide the corresponding booking UID, eventTypeId and duration. Skip just this appointment and use its saved rules.",
        ],
      ],
    },
  );
  add(
    one,
    "get",
    "invites/availability/open",
    "checkOpenInvites",
    "Recheck all open invitations",
    "OpenInvite[]",
  );
  add(
    one,
    "get",
    "invites/week",
    "checkWeek",
    "Check seven days of one-off starts without reserving them",
    "Check[]",
    {
      query: [
        ...draft,
        ["from", date, true, "First day in timeZone."],
        ["interval", { type: "integer", enum: [15, 30, 60] }],
      ],
      description:
        "Checks the seven calendar dates beginning on from. Includes eligible times outside working hours. Skipped clock minutes are omitted and repeated times have separate UTC instants. The interval defaults to 30 minutes.",
    },
  );
  add(
    one,
    "get",
    "invites/suggestions",
    "suggestTimes",
    "Find times within working hours",
    "Suggestions",
    {
      query: [
        ...draft,
        ["from", date, true],
        ["days", integer(1, 28)],
        ["interval", { type: "integer", enum: [15, 30, 60] }],
        ["selected", list(instant, 0, 2)],
        ["guestTimeZone", zone],
        ["guestStart", str],
        ["guestEnd", str],
        ["guestWeekdays", bool],
      ],
      description:
        "Optional guest hours apply in guestTimeZone. Defaults are weekdays 09:00 through 17:00. A true incomplete flag indicates limited imported calendar coverage.",
    },
  );
  add(
    one,
    "get",
    "invites/recovery",
    "recoverInvite",
    "Recover a recent unchanged invitation",
    "Invite",
    { headers: [attempt] },
  );
  resource(one, "invites", "Invite", "one-off invitation", {
    versioned: true,
    query: [["tag", str]],
  });
  add(
    one,
    "get",
    "invites/{id}/status",
    "getInviteStatus",
    "Check acceptance and remaining choices",
    "InviteStatus",
  );
  add(
    publicTag,
    "post",
    "i/{id}/alternatives",
    "suggestAlternatives",
    "Suggest different times for a personal one-off invitation",
    "SuggestionSaved",
    {
      security: [],
      body: "AlternativeInput",
      headers: [
        param(
          "OfferVersion",
          "If-Match",
          "header",
          str,
          true,
          "The version shown on the one-off invitation.",
        ),
      ],
      description:
        "Submit one to three whole-minute times within 366 days. The organizer can review them. No booking or hold is made. Identical sets do not create another entry. Up to three active sets per invitation version. No guest identity, availability information or replies are returned.",
    },
  );
  add(publicTag, "get", "i/{id}", "getOffer", "Read an invitation or private link", "Listing", {
    security: [],
  });
  add(
    publicTag,
    "get",
    "public/{username}",
    "getDirectory",
    "Read the public directory",
    "Directory",
    { security: [] },
  );
  add(
    publicTag,
    "get",
    "public/{username}/{slug}",
    "getPublicLink",
    "Read a reusable meeting page",
    "Listing",
    { security: [] },
  );
  const bound = { anyOf: [date, instant] };
  add(publicTag, "get", "timezones", "getTimeZones", "Search IANA time zones", "ZoneResults", {
    security: [],
    description:
      "Returns names by default. The cities format pairs each identifier with the final component of its IANA name, with spaces in place of underscores. This is a list of zones, not a city database.",
    query: [
      ["search", { ...str, maxLength: 100 }],
      ["limit", integer(1, 250)],
      ["format", values("names", "cities")],
    ],
  });
  const slotParams = [
    [
      "bookingUidToReschedule",
      id,
      false,
      "Requires organizer access or a matching guest receipt. If-Match checks the booking revision.",
    ],
    ["eventTypeId", id],
    ["username", str],
    ["eventTypeSlug", str],
    ["privateLinkId", id],
    ["start", bound],
    ["end", bound],
    ["duration", duration],
    ["timeZone", zone],
    ["format", values("range", "time", "days")],
    ["displayFrom", date],
    ["displayDays", integer(1, 7)],
  ];
  const overrideParams = [
    ["allowConflicts", bool],
    ["allowBookingOutOfBounds", bool],
    ["skipBookingLimits", bool],
  ];
  add(
    editing,
    "get",
    "event-types/{id}/host-booking",
    "getHostBooking",
    "Open an eligible personal link for an organizer booking",
    "Listing",
  );
  add(
    editing,
    "get",
    "event-types/{id}/troubleshoot",
    "explainTime",
    "Check a single start and list restrictions",
    "Diagnosis",
    {
      query: [
        ["start", instant, true],
        ["duration", duration],
        ["bookingUid", id],
        ["hostId", values("owner")],
        ["overrideHost", values("owner")],
        ...overrideParams,
      ],
      headers: [match],
      description:
        "Use overrideHost=owner to see which restrictions would be bypassed. The available flag still checks protected conflicts.",
    },
  );
  add(
    editing,
    "get",
    "slots/host-override-options/{eventTypeId}",
    "getHostOptions",
    "Find eligible organizers for a personal link",
    "HostOptions",
    {
      query: [
        ["search", { ...str, maxLength: 100 }],
        ["afterUserId", values("owner")],
      ],
    },
  );
  for (const force of [false, true]) {
    const path = "bookings/" + (force ? "force" : "with-host") + "/{hostUserId}";
    const caution = force
      ? " Review the restrictions first. Send the reviewed set in expectedOverrides. Active bookings, holds, one-off offers and out-of-office periods stay protected."
      : "";
    add(
      editing,
      "get",
      "slots/" + (force ? "host-overrides" : "with-host") + "/{hostUserId}",
      force ? "getHostOverrides" : "getHostTimes",
      force ? "Check availability with exceptions" : "Find the organizer’s ordinary times",
      "HostSlots",
      {
        query: force ? [...slotParams, ...overrideParams] : slotParams,
        headers: [match],
        description:
          "For a personal link use owner. Group times in the specified timeZone. The days format returns just the available dates." +
          caution,
      },
    );
    add(
      editing,
      "post",
      path,
      force ? "bookWithOverrides" : "bookForGuest",
      force ? "Create a booking with reviewed exceptions" : "Book for a guest",
      "Booked",
      {
        body: force ? "ForceBook" : "Book",
        headers: [match, retry],
        created: true,
        description:
          "Use If-Match with the link version. This saves the meeting without sending a notification." +
          caution,
      },
    );
    add(
      editing,
      "post",
      path + "/{uid}/reschedule",
      force ? "moveWithOverrides" : "moveForGuest",
      force ? "Move a booking with reviewed exceptions" : "Reschedule for a guest",
      "Booking",
      {
        body: force ? "ForceMove" : "Move",
        headers: [match, retry],
        created: true,
        description: "Use If-Match with the booking version. Retains the UID." + caution,
      },
    );
  }
  add(
    editing,
    "get",
    "bookings/{uid}/availability-overrides",
    "getOverrideHistory",
    "Read private booking exceptions",
    "Overrides",
    {
      query: [
        ["after", instant],
        ["afterId", id],
      ],
    },
  );
  add(publicTag, "get", "slots", "getSlots", "Find available days or starts", "Slots", {
    security: [{}, ...guest, ...owner],
    headers: [match],
    description:
      "Identify the event by ID, private alias ID, or username and slug. Guests rescheduling must include their private receipt. The organizer can use the booking UID. Date boundaries include both calendar days in the event zone. Timestamp end is exclusive. Grouping and display filters use the visitor's zone.",
    query: slotParams,
  });
  add(publicTag, "post", "slots/reservations", "reserve", "Temporarily hold one start", "Hold", {
    security: [{}, ...owner],
    description:
      "Guests receive five minutes. Organizer access is required to change reservationDuration. The earliest of the meeting cutoff, link expiry and reservation limit determines reservationUntil.",
    headers: [match, holdKey],
    body: "Reserve",
    created: true,
  });
  add(
    publicTag,
    "get",
    "slots/reservations",
    "recoverHold",
    "Check an interrupted hold attempt",
    "Hold",
    {
      security: [],
      headers: [proof],
      query: [
        ["reference", id, true, "The public listing ID. Use the alias ID for a private link."],
      ],
      description:
        "Read only. Returns the original hold while it is active and unchanged, or 404. The private request UUID must match the original POST. A booking uses a separate request key.",
    },
  );
  const holdMatch = param(
    "HoldVersion",
    "X-Anveio-Hold-Version",
    "header",
    { ...str, pattern: "^[1-9][0-9]*$" },
    false,
    "Use the current holdVersion. A stale hold returns 412 and stays in place. If-Match separately checks the invitation.",
  );
  const hold = "slots/reservations/{uid}";
  const revision = param(
    "RequiredHoldVersion",
    "X-Anveio-Hold-Version",
    "header",
    { ...str, pattern: "^[1-9][0-9]*$" },
    true,
    "Use the current holdVersion.",
  );
  add(
    publicTag,
    "get",
    hold + "/series",
    "seriesAlternatives",
    "List replacement times for a later occurrence",
    "SeriesOptions",
    {
      security: [],
      headers: [holdMatch],
      query: [
        ["occurrence", integer(2, 52), true],
        ["date", date],
      ],
      description: "Use a date within three days of that occurrence in the host time zone.",
    },
  );
  add(
    publicTag,
    "patch",
    hold + "/series",
    "changeSeries",
    "Review or replace a later meeting without extending the hold",
    "Hold",
    {
      security: [],
      headers: [revision],
      body: "ChangeSeries",
      description:
        "Use an empty object to recheck the series. Set start to null to return one occurrence to the host's original cadence.",
    },
  );
  add(
    privateTag,
    "get",
    "guest/series",
    "seriesReceipt",
    "Read dates from a set of private receipts",
    "SeriesDate[]",
    {
      security: guest,
      description:
        "Pass two to 52 distinct comma-separated receipt IDs for the same series in X-Anveio-Booking. Results are in request order.",
    },
  );
  add(publicTag, "get", hold, "getHold", "Read a live hold", "Hold", { security: [] });
  add(publicTag, "patch", hold, "changeHold", "Replace a hold while retaining its UID", "Hold", {
    security: [{}, ...owner],
    description:
      "Use the latest hold revision before switching. The organizer may change reservationDuration.",
    headers: [match, holdMatch],
    body: "Reserve",
  });
  add(publicTag, "delete", hold, "releaseHold", "Release a hold", "Released", {
    security: [],
    headers: [holdMatch],
  });
  add(publicTag, "post", "bookings", "book", "Accept a time or submit it for approval", "Booked", {
    security: [],
    created: true,
    headers: [retry, held(false)],
    body: "Book",
    description:
      "For a reviewed recurring hold, send recurrenceCount and all recurrenceStarts in the reviewed order. Use the booking status to distinguish accepted from pending. Keep the receipt private. To recover a lost one-off response supply a UUIDv4 idempotency key, a reservationUid and the same UID in X-Anveio-Reservation. Multiple occurrences return an array.",
  });
  add(
    publicTag,
    "get",
    "i/{id}/receipt",
    "recoverReceipt",
    "Recover a lost one-off response for ten minutes",
    "Recovered",
    { security: [], headers: [proof, held(true)] },
  );
  add(privateTag, "get", "guest", "getReceipt", "Read a guest confirmation", "Guest", {
    security: guest,
  });
  add(
    privateTag,
    "get",
    "guest/options",
    "getGuestOptions",
    "Read permitted alternatives",
    "Listing",
    { security: guest },
  );
  for (const [action, body, summary] of [
    ["reschedule", "Move", "Move the meeting"],
    ["cancel", "Cancel", "Cancel the meeting"],
  ])
    add(privateTag, "post", "guest/" + action, action + "AsGuest", summary, "Guest", {
      body,
      security: guest,
      headers: [match],
    });
  const sort = values("asc", "desc");
  resource(links, "event-types", "Link", "reusable link", {
    versioned: true,
    query: [
      ["username", str],
      ["eventSlug", str],
      ["sortCreatedAt", sort],
      ["tag", str],
    ],
  });
  const aliasPath = "event-types/{parentId}/private-links";
  add(links, "get", aliasPath, "listAliases", "List private aliases", "Alias[]");
  add(links, "post", aliasPath, "createAlias", "Create a private alias", "Alias", {
    body: "CreateAlias",
    headers: [match, retry],
    created: true,
    description:
      "Use the resulting ID as privateLinkId. For timeOptions use a single-use alias and starts from live availability.",
  });
  add(
    links,
    "patch",
    aliasPath + "/{id}",
    "editAlias",
    "Update an alias and release its guest holds",
    "Alias",
    {
      body: "AliasPatch",
      headers: [match, retry],
      description: "Send the private link version. Each use or edit increments the version.",
    },
  );
  add(
    links,
    "delete",
    aliasPath + "/{id}",
    "deleteAlias",
    "Retire a private alias",
    "DeletedAlias",
    { headers: [match] },
  );
  add(editing, "get", "bookings", "listBookings", "Search personal bookings", "Booking[]", {
    paged: true,
    query: [
      ...cursor,
      ["status", list(values(...status.enum, "upcoming", "unconfirmed", "past", "recurring"))],
      ["eventTypeId", list(id)],
      ["eventTypeIds", list(id)],
      ["bookingUid", id],
      ["attendeeEmail", str],
      ["attendeeName", str],
      ["tag", str],
      ...[
        "afterStart",
        "beforeEnd",
        "afterCreatedAt",
        "beforeCreatedAt",
        "afterUpdatedAt",
        "beforeUpdatedAt",
      ].map((k) => [k, instant]),
      ...["sortStart", "sortEnd", "sortCreated", "sortUpdatedAt"].map((k) => [k, sort]),
    ],
  });
  add(editing, "get", "bookings/{uid}", "getBooking", "Read a booking by UID", "Booking");
  add(
    editing,
    "patch",
    "bookings/{uid}/location",
    "changeLocation",
    "Change the location for a booking",
    "Booking",
    { body: "LocationChange", headers: [match] },
  );
  for (const [action, operationId, body, summary] of [
    ["confirm", "confirmBooking", "Reason", "Accept a pending request"],
    ["decline", "declineBooking", "Reason", "Decline a pending request"],
    ["reschedule", "moveBooking", "Move", "Replace the start time"],
    [
      "request-reschedule",
      "requestChange",
      "RequestChange",
      "Request a new time and free the current one",
    ],
    ["cancel", "cancelBooking", "Cancel", "Cancel a booking"],
    ["tags", "saveBookingTags", "PersonalTags", "Replace private booking tags"],
    ["note", "saveNote", "Note", "Save an organizer-only note"],
  ])
    add(editing, "post", "bookings/{uid}/" + action, operationId, summary, "Booking", {
      body,
      created: action === "reschedule",
      headers: [match],
    });
  add(
    proposal,
    "post",
    "proposals",
    "submitProposal",
    "Propose several starts on an eligible reusable link",
    "Proposal",
    { security: [], created: true, headers: [retry], body: "Propose" },
  );
  add(
    proposal,
    "get",
    "proposal",
    "getGuestProposal",
    "Read proposal status as the guest",
    "Proposal",
    { security: proponent },
  );
  add(
    proposal,
    "post",
    "proposal/withdraw",
    "withdrawProposal",
    "Withdraw an undecided proposal",
    "Proposal",
    { security: proponent, headers: [match] },
  );
  add(proposal, "get", "proposals", "listProposals", "Review proposals", "ProposalReview[]", {
    paged: true,
    query: [...cursor, ["status", values("open")]],
  });
  add(proposal, "get", "proposals/{id}", "getProposal", "Read a proposal", "ProposalReview");
  add(
    proposal,
    "post",
    "proposals/{id}/confirm",
    "acceptProposal",
    "Book one proposed start",
    "Booking",
    { body: "Pick", headers: [match] },
  );
  add(
    proposal,
    "post",
    "proposals/{id}/reject",
    "rejectProposal",
    "Decline all proposed starts",
    "ProposalReview",
    { body: "Reason", headers: [match] },
  );
  add(
    account,
    "get",
    "profile-images/{id}",
    "getProfileImage",
    "Read the current public profile image",
    "image/webp",
    { security: [] },
  );
  add(account, "get", "me", "getProfile", "Read the organizer profile", "Profile");
  add(account, "patch", "me", "editProfile", "Edit the organizer profile", "Profile", {
    body: "ProfilePatch",
  });
  add(
    account,
    "post",
    "workspace/links",
    "searchLinks",
    "Search booking links without putting filter text in URLs",
    "LinkPage",
    {
      body: "LinkQuery",
      description:
        "Organizer-only read. Searches titles, slugs and tags before paging, with the most recently created links first. Pages start at 1 and clamp to the last available page.",
    },
  );
  add(
    account,
    "post",
    "workspace/search",
    "searchCalendar",
    "Find links and bookings by title, tag or guest",
    "QuickMatches",
    {
      body: "QuickSearch",
      description:
        "Private read. Search titles, tags, link slugs or the primary guest’s name, email or phone. Returns counts and the eight most recent results of each kind. Consumed invitations are omitted.",
    },
  );
  add(
    account,
    "post",
    "workspace/bookings",
    "searchMeetings",
    "Search, view or export the organizer’s bookings",
    "BookingResults",
    {
      body: "BookingSearch",
      description:
        "Read only. Choose list for a page of results after filtering and sorting. Choose calendar for a day, week or month around a date in the organizer’s zone. Set download to true to export the complete filtered result as CSV, independent of pagination. A calendar export includes each overlapping meeting once.",
    },
  );
  add(
    account,
    "post",
    "workspace/insights",
    "reportMeetings",
    "Summarize meetings or inspect a selected period",
    "ReportResults",
    {
      body: "ReportQuery",
      description:
        "Read only. Enter inclusive dates in a specified time zone, up to 366 days. By default this returns daily totals, comparisons, host counts and titles. Include detail to return the meetings behind one metric, sorted by start time with 25 results per page. No contact information, notes or booking receipts.",
    },
  );
  add(account, "get", "workspace", "prepareInvite", "Load a limited organizer view", "Workspace", {
    query: [
      ["view", values("composer", "summary", "setup"), true],
      ["template", id, false, "Reuse permitted fields from a prior invite with view=composer."],
    ],
  });
  add(account, "get", "me/onboarding", "getOnboarding", "Read setup status", "Onboarding");
  add(
    account,
    "patch",
    "me/onboarding",
    "finishOnboarding",
    "Set a username or finish setup",
    "Onboarding",
    {
      body: "FinishSetup",
      headers: [match],
      description:
        "To save setup details, include completedOnboarding=true and the opaque If-Match version from workspace?view=setup. Completion cannot be reset.",
    },
  );
  add(
    account,
    "get",
    "me/invite-defaults",
    "getDefaults",
    "Read private invitation defaults",
    "Preferences",
  );
  add(
    account,
    "put",
    "me/invite-defaults",
    "replaceDefaults",
    "Save defaults for new composer drafts",
    "Preferences",
    { body: "InviteDefaults", headers: [match] },
  );
  add(
    account,
    "delete",
    "me/invite-defaults",
    "resetDefaults",
    "Restore the standard composer defaults",
    "Preferences",
    { headers: [match] },
  );
  add(editing, "get", "me/activity", "readActivity", "Check recent guest changes", "Activity", {
    query: [
      ["view", values("all", "unread", "count")],
      ["page", version],
      ["limit", integer(1, 50)],
    ],
  });
  add(
    editing,
    "patch",
    "me/activity",
    "markActivity",
    "Mark only the reviewed versions as read",
    "Marked",
    { body: "Seen" },
  );
  const travel = "me/travel-schedules",
    entry = travel + "/{id}";
  const tripVersion = param(
    "TripVersion",
    "If-Match",
    "header",
    str,
    true,
    "Use the trip's current revision. Missing or outdated versions return 412.",
  );
  add(hours, "get", travel, "listTravel", "List current and upcoming trips", "TravelPlan");
  add(hours, "post", travel, "createTrip", "Change the default hours for a trip", "Trip", {
    body: "CreateTrip",
    created: true,
    description:
      "Both dates are inclusive at the destination. Pass null for endDate to stay indefinitely. Trips cannot overlap by date or by instant. Booked meetings and one-off offers keep their original times.",
  });
  add(hours, "get", entry, "getTrip", "Read a current or future trip", "Trip");
  add(hours, "patch", entry, "editTrip", "Edit a trip", "Trip", {
    headers: [tripVersion],
    body: "TripPatch",
  });
  add(hours, "delete", entry, "removeTrip", "Remove a trip", "Trip", { headers: [tripVersion] });
  resource(hours, "schedules", "Schedule", "schedule", { versioned: true });
  resource(hours, "busy", "Busy", "busy block");
  add(
    hours,
    "post",
    "workspace/time-off",
    "reviewTimeOff",
    "Review meetings and invitations during time off",
    "TimeOffReview",
    {
      body: "TimeOffDates",
      description:
        "Read overlapping personal bookings and open one-off choices for inclusive dates in their schedules’ time zones. Restrict to one schedule with scheduleId. Does not create time off, move meetings or send messages.",
    },
  );
  resource(hours, "me/ooo", "Absence", "period away", {
    versioned: true,
    query: [
      ["sortStart", sort],
      ["sortEnd", sort],
      ["take", { ...integer(1, 250), default: 250 }],
      ["skip", { ...integer(0), default: 0 }],
    ],
  });
  add(
    hours,
    "get",
    "schedules/default",
    "getDefaultSchedule",
    "Read the default personal schedule",
    "Schedule",
  );
  add(
    account,
    "get",
    "me/booking-limits",
    "getBookingLimits",
    "Read personal booking limits",
    "BookingLimits",
    { description: "A zero value means unlimited." },
  );
  add(
    account,
    "patch",
    "me/booking-limits",
    "editBookingLimits",
    "Change personal booking limits",
    "BookingLimits",
    {
      body: "BookingLimitsPatch",
      description:
        "Omit unchanged intervals. Use null or zero to clear one limit. Unset limits return zero.",
    },
  );
  add(
    account,
    "delete",
    "me/booking-limits",
    "clearBookingLimits",
    "Remove all personal booking limits",
    null,
  );
  return { paths, parameters, responses };
}

export function calendarOpenAPI() {
  const { paths, parameters, responses } = buildPaths();
  const header = (name, description) => ({ type: "apiKey", in: "header", name, description });
  return {
    openapi: "3.1.1",
    info: {
      title: "Anveio Calendar",
      version: "2.0.0",
      description:
        "Personal scheduling in Guardian. This is a tested subset of the Anveio API. JSON bodies have a 64 KiB limit. The server normalizes whitespace and timestamps, validates IANA zones and contact fields, and rechecks business rules and conflicts. Responses can include additional fields. No message or external invitation is sent. Use only a private disposable instance for interactive testing.",
    },
    servers: [
      {
        url: "http://127.0.0.1:4268/calendar/api/v2",
        description: "Local preview on this machine",
      },
    ],
    paths,
    components: {
      securitySchemes: {
        OwnerBearer: {
          type: "http",
          scheme: "bearer",
          description:
            "Existing organizer authorization for an explicitly configured shared workspace only. Never send to loopback.",
        },
        LocalPreview: header(
          "X-Anveio-Workspace",
          "Use the literal value local only in an isolated loopback preview.",
        ),
        GuestReceipt: header(
          "X-Anveio-Booking",
          "Private receiptId from the guest confirmation. The public booking UID does not grant access.",
        ),
        ProposalReceipt: header("X-Anveio-Proposal", "Private receiptId from the proposal."),
      },
      parameters,
      responses,
      schemas: { ...personalSchemas(), Released: object({ uid: id }) },
    },
  };
}
