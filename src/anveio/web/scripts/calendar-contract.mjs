import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import Ajv from "ajv/dist/2020.js";
import formats from "ajv-formats";

export const manifest = new URL("../../../../docs/calendar/anveio-v2.json", import.meta.url);

function client(call) {
  const spec = JSON.parse(readFileSync(manifest, "utf8"));
  const root = "urn:anveio:calendar";
  const validator = new Ajv({ strict: false, allErrors: true, validateFormats: true });
  formats(validator);
  // Give fragment refs the same base as the real document. Resolve each
  // schema once across all requests and compile even unused components.
  validator.addSchema({ $id: root, components: spec.components });
  const checks = new Map();
  function compile(schema) {
    const key = JSON.stringify(schema);
    if (!checks.has(key)) {
      const prepared = JSON.parse(key, (k, v) => (k === "$ref" ? root + v : v));
      checks.set(key, validator.compile(prepared));
    }
    return checks.get(key);
  }
  for (const name of Object.keys(spec.components.schemas))
    compile({ $ref: "#/components/schemas/" + name });
  function validate(schema, value, where) {
    const check = compile(schema);
    if (!check(value))
      throw new Error(where + " " + validator.errorsText(check.errors, { separator: ", " }));
  }
  const deref = (value) =>
    value.$ref
      ? value.$ref
          .slice(2)
          .split("/")
          .reduce((cursor, key) => cursor[key], spec)
      : value;
  const operations = new Map();
  for (const [path, entry] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(entry)) {
      assert.ok(
        op.operationId && !operations.has(op.operationId),
        "Expected a unique operationId for " + method + " " + path,
      );
      operations.set(op.operationId, { ...op, path, method: method.toUpperCase() });
    }
  }
  const pending = new Set(operations.keys());
  async function check(
    name,
    {
      path = {},
      query = {},
      headers = {},
      body,
      fail,
      anonymous = false,
      asOwner = false,
      badInput = false,
    } = {},
  ) {
    const op = operations.get(name);
    assert.ok(op, "Unknown operation: " + name);
    const params = new URLSearchParams();
    let url = op.path.slice(1);
    const supplied = { path, query, header: headers };
    const allowed = new Set();
    for (const p of op.parameters ?? []) {
      const field = deref(p);
      const value = supplied[field.in][field.name];
      allowed.add(field.in + "/" + field.name);
      if (value === undefined) {
        if (!badInput) assert.ok(!field.required, name + " is missing " + field.name);
        continue;
      }
      if (!badInput) validate(field.schema, value, name + " / " + field.name);
      if (field.in === "path") url = url.replace("{" + field.name + "}", encodeURIComponent(value));
      if (field.in === "query")
        for (const one of [value].flat()) params.append(field.name, String(one));
    }
    const acceptsOwner = op.security.some((entry) => Object.hasOwn(entry, "LocalPreview"));
    if (asOwner) assert.ok(acceptsOwner, name + " does not accept organizer access");
    const useOwner =
      asOwner || (acceptsOwner && !op.security.some((entry) => Object.keys(entry).length === 0));
    for (const choice of op.security)
      for (const scheme of Object.keys(choice)) {
        const auth = spec.components.securitySchemes[scheme];
        assert.ok(auth, "Unknown security scheme " + scheme);
        if (scheme === "LocalPreview" || scheme === "OwnerBearer") continue;
        allowed.add("header/" + auth.name);
        if (!op.security.some((entry) => Object.keys(entry).length === 0))
          assert.ok(headers[auth.name], name + " needs " + auth.name);
      }
    for (const [type, values] of Object.entries(supplied))
      for (const field of Object.keys(values))
        assert.ok(allowed.has(type + "/" + field), name + " unexpected " + field);
    assert.ok(!url.includes("{"), name + " has an unresolved path");
    assert.equal(!!op.requestBody, body !== undefined, name + " body");
    if (op.requestBody) {
      const schema = op.requestBody.content["application/json"].schema;
      if (badInput)
        assert.ok(!compile(schema)(body), name + " should reject the malformed request");
      else validate(schema, body, name + " request");
    }
    const target = (useOwner && !anonymous ? "!" : "") + url + (params.size ? "?" + params : "");
    // Every operation documented as private must also reject an
    // unauthenticated request with the same valid parameters and body.
    if (useOwner && !anonymous && !fail) {
      const denied = await call(target.slice(1), op.method, body, headers);
      assert.equal(denied.status, 401, name + " needs owner access");
      validate(
        deref(op.responses.default).content["application/json"].schema,
        await denied.json(),
        name + " access failure",
      );
    }
    const response = await call(target, op.method, body, headers);
    const expected = fail ?? Number(Object.keys(op.responses).find((k) => k !== "default"));
    if (response.status === 200 && op.responses[200]?.content?.["image/webp"]) {
      assert.equal(expected, 200);
      assert.equal(response.headers.get("content-type"), "image/webp");
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      pending.delete(name);
      return;
    }
    if (response.status === 204) {
      assert.equal(expected, 204, name + " unexpected empty response");
      assert.equal(await response.text(), "");
      assert.ok(!deref(op.responses[204]).content);
      pending.delete(name);
      return;
    }
    const result = await response.json();
    assert.equal(
      response.status,
      expected,
      name + " " + response.status + " / " + (result.error?.message ?? "success"),
    );
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    const schema = deref(op.responses[response.status] ?? op.responses.default).content[
      "application/json"
    ].schema;
    validate(schema, result, name + " response");
    if (!fail) pending.delete(name);
    return fail ? result.error : result.data;
  }
  return {
    check,
    done: () => {
      assert.deepEqual([...pending], [], "No valid response for " + [...pending].join(", "));
      return operations.size;
    },
  };
}

const match = (item) => ({ "If-Match": String(item.version) });
const attempt = () => ({ "Idempotency-Key": crypto.randomUUID() });

// The built Nitro loopback server and the in-process handler run the same
// requests against fresh workspaces. No recorded requests or real contacts.
export async function exerciseContract(call, monday) {
  const { check, done } = client(call);
  const at = (day, hour = 16) =>
    new Date(Date.parse(monday) + (24 * day + hour - 16) * 3600000).toISOString();
  const first = at(0),
    next = at(1),
    last = at(2);
  const options = [first, next, last];
  const from = first.slice(0, 10);
  const event = { title: "Studio visit", lengthInMinutes: 30, timeZone: "UTC" };
  const attendee = { name: "Taylor", email: "taylor@example.test", timeZone: "Asia/Kathmandu" };
  await check("getProfile", { anonymous: true, fail: 401 });
  const initialProfile = await check("getProfile");
  const { PhotonImage } = await import("@cf-wasm/photon/node");
  const testImage = new PhotonImage(new Uint8Array(4 * 4 * 4).fill(255), 4, 4);
  let small;
  try {
    small = Buffer.from(testImage.get_bytes()).toString("base64");
  } finally {
    testImage.free();
  }
  const photo = await check("editProfile", {
    body: { avatarUrl: "data:image/png;base64," + small, previousAvatarUrl: null },
  });
  const imagePath = { id: photo.avatarUrl.split("/").at(-1) };
  await check("getProfileImage", { path: imagePath });
  await check("editProfile", { body: { avatarUrl: null, previousAvatarUrl: photo.avatarUrl } });
  await check("getProfileImage", { path: imagePath, fail: 404 });
  const amended = await check("editProfile", {
    body: {
      name: "River",
      bio: "Studio",
      bookingAppearance: {
        theme: "light",
        cornerStyle: "sharp",
        layouts: ["column"],
        brandColors: { light: "#4441a3", dark: "#e4b3ff" },
      },
      timeZone: "UTC",
      timeFormat: 24,
      weekStart: "Saturday",
      defaultScheduleId: initialProfile.defaultScheduleId,
    },
  });
  assert.deepEqual(amended.bookingAppearance.layouts, ["column"]);
  assert.equal(amended.timeFormat, 24);
  assert.equal(amended.weekStart, "Saturday");
  await check("getOnboarding");
  const { setup } = await check("prepareInvite", { query: { view: "setup" } });
  await check("finishOnboarding", {
    headers: match(setup),
    body: {
      completedOnboarding: true,
      setup: { name: "River", timeZone: "UTC", scheduleTimeZone: "UTC" },
    },
  });
  const trip = await check("createTrip", {
    body: { timeZone: "Europe/London", startDate: from, endDate: null },
  });
  const tripPath = { id: trip.id };
  await check("listTravel", { anonymous: true, fail: 401 });
  assert.deepEqual((await check("listTravel")).items, [trip]);
  assert.deepEqual(await check("getTrip", { path: tripPath }), trip);
  const view = await check("prepareInvite", { query: { view: "composer" } });
  assert.equal(view.travel.dates[0].timeZone, trip.timeZone);
  const changedTrip = await check("editTrip", {
    path: tripPath,
    headers: match(trip),
    body: { endDate: last.slice(0, 10) },
  });
  await check("removeTrip", { path: tripPath, headers: match(trip), fail: 412 });
  await check("removeTrip", { path: tripPath, headers: match(changedTrip) });
  assert.deepEqual((await check("listTravel")).items, []);
  const base = await check("getDefaults");
  const settings = await check("replaceDefaults", {
    headers: match(base),
    body: { lengthInMinutes: 20, holdOptions: false },
  });
  await check("resetDefaults", { headers: match(settings) });
  await check("listSchedules");
  assert.equal((await check("getDefaultSchedule")).isDefault, true);
  await check("getBookingLimits");
  assert.equal((await check("editBookingLimits", { body: { perDay: 10 } })).perDay, 10);
  assert.equal((await check("editBookingLimits", { body: { perDay: null } })).perDay, 0);
  await check("editBookingLimits", { body: { perDay: 1, perYear: 10 } });
  await check("clearBookingLimits");
  assert.ok(Object.values(await check("getBookingLimits")).every((v) => v === 0));
  assert.deepEqual(
    await check("getTimeZones", { query: { search: "New York", limit: 1, format: "cities" } }),
    [{ city: "New York", timezone: "America/New_York" }],
  );
  assert.ok((await check("getTimeZones")).includes("UTC"));
  const schedule = await check("createSchedule", { body: { name: "Office", timeZone: "UTC" } });
  const s = { id: schedule.id };
  await check("getSchedule", { path: s });
  const revised = await check("editSchedule", {
    path: s,
    headers: match(schedule),
    body: { name: "April" },
  });
  await check("listAbsences");
  const closure = { start: from, end: from, scheduleId: s.id };
  const readClosure = await check("reviewTimeOff", { body: closure });
  const reviewed = { "X-Anveio-Time-Off-Review": readClosure.revision };
  await check("createAbsence", { body: { start: from, end: from }, headers: reviewed, fail: 409 });
  const off = await check("createAbsence", { body: closure, headers: reviewed });
  assert.equal(
    (
      await check("listAbsences", {
        query: { sortStart: "desc", sortEnd: "asc", take: 1, skip: 0 },
      })
    )[0].id,
    off.id,
  );
  const absence = { id: off.id };
  await check("getAbsence", { path: absence });
  await check("editAbsence", { path: absence, headers: reviewed, body: { reason: "Holiday" } });
  await check("deleteAbsence", { path: absence });
  await check("deleteSchedule", { path: s, headers: match(revised) });
  await check("listBusyBlocks");
  const block = await check("createBusy", { body: { start: first, end: at(0, 17) } });
  const busy = { id: block.id };
  await check("getBusy", { path: busy });
  await check("editBusy", { path: busy, body: { title: "Protected time" } });
  const draft = { lengthInMinutes: 30, start: options, timeZone: "UTC" };
  const checked = await check("checkTimes", { query: draft });
  assert.equal(checked[0].available, false);
  const week = await check("checkWeek", { query: { lengthInMinutes: 30, timeZone: "UTC", from } });
  assert.equal(week.length, 336);
  assert.deepEqual(
    week.find((o) => o.start === first),
    checked[0],
  );
  await check("deleteBusy", { path: busy });
  await check("suggestTimes", {
    query: {
      from,
      days: 4,
      interval: 30,
      lengthInMinutes: 30,
      selected: [next],
      guestTimeZone: "Europe/London",
      guestWeekdays: true,
    },
  });
  const locations = [
    { type: "link", link: "https://meeting.example.test/room42", public: false, label: "Online" },
    { type: "attendeePhone" },
  ];
  const descriptionBlocks = [{ kind: "paragraph", runs: [{ text: "Come prepared", bold: true }] }];
  const copy = {
    invitation: {
      ...event,
      locations,
      descriptionBlocks,
      organizerName: "River",
      options: [],
      holdOptions: true,
    },
    day: from,
    h24: true,
  };
  const initial = await check("readDraft");
  const partial = await check("saveDraft", { body: copy, headers: match(initial) });
  const cleared = await check("deleteDraft", { headers: match(partial) });
  await check("saveDraft", { body: copy, headers: match(partial), fail: 412 });
  const savedDraft = await check("saveDraft", {
    body: { ...copy, invitation: { ...copy.invitation, options } },
    headers: match(cleared),
  });
  const key = attempt(),
    body = { ...event, locations, descriptionBlocks, options, draftVersion: savedDraft.version };
  await check("createInvite", {
    body: { ...body, options: [...options, at(3)] },
    badInput: true,
    fail: 422,
  });
  const saved = await check("createInvite", { body, headers: key });
  assert.equal((await check("readDraft")).draft, null);
  const findLink = await check("searchCalendar", { body: { search: saved.title } });
  assert.ok(findLink.links.some((e) => e.id === saved.id));
  const path = { id: saved.id };
  assert.equal((await check("createInvite", { body, headers: key })).id, saved.id);
  assert.equal((await check("recoverInvite", { headers: key })).id, saved.id);
  await check("listInvites");
  const listings = await check("searchLinks", {
    body: { scope: "oneOff", search: event.title, page: 1 },
  });
  assert.ok(listings.events.some((item) => item.id === saved.id));
  await check("searchLinks", { body: {}, anonymous: true, fail: 401 });
  await check("getInvite", { path });
  const suggested = {
    path,
    headers: match(saved),
    body: { timeZone: "Pacific/Auckland", starts: [at(4), at(5)] },
  };
  await check("suggestAlternatives", suggested);
  await check("suggestAlternatives", suggested);
  assert.equal((await check("getInviteStatus", { path })).alternatives.length, 1);
  await check("readActivity", { query: { view: "all" } });
  await check("checkOpenInvites");
  await check("prepareInvite", { query: { view: "composer", template: saved.id } });
  const edit = {
    path,
    headers: { ...attempt(), ...match(saved) },
    body: { title: "Office visit" },
  };
  await check("editInvite", edit);
  await check("suggestAlternatives", { ...suggested, fail: 412 });
  await check("editInvite", { ...edit, headers: match(saved), fail: 412 });
  await check("recoverInvite", { headers: key, fail: 409 });
  await check("getInviteStatus", { path });
  const listed = await check("getOffer", { path });
  assert.equal(listed.options.length, 3);
  assert.equal(listed.locationOptions.length, 2);
  assert.equal(listed.description, "Come prepared");
  assert.deepEqual(listed.descriptionBlocks, descriptionBlocks);
  assert.ok(!JSON.stringify(listed).includes("room42"));
  const select = { eventTypeId: saved.id };
  await check("book", {
    body: { ...select, start: first, attendee, typo: "bad" },
    badInput: true,
    fail: 422,
  });
  await check("reserve", {
    body: { ...select, slotStart: first, reservationDuration: 0 },
    badInput: true,
    fail: 422,
  });
  await check("getSlots", { query: { ...select, format: "range" } });
  await check("getSlots", { query: { ...select, format: "days", timeZone: attendee.timeZone } });
  const reserve = { body: { ...select, slotStart: first }, headers: match(listed) };
  const custom = { ...reserve, body: { ...reserve.body, reservationDuration: 8 } };
  await check("reserve", { ...custom, fail: 401 });
  const longer = await check("reserve", { ...custom, asOwner: true });
  assert.equal(longer.reservationDuration, 8);
  assert.equal(longer.slotStart, first);
  assert.equal(longer.reservationUid, longer.uid);
  assert.equal(longer.reservationUntil, longer.expiresAt);
  await check("changeHold", { ...custom, path: { uid: longer.uid }, fail: 401 });
  await check("changeHold", { ...custom, path: { uid: longer.uid }, asOwner: true });
  await check("releaseHold", { path: { uid: longer.uid } });
  const starting = { ...reserve, headers: { ...reserve.headers, ...attempt() } };
  const spare = await check("reserve", starting);
  const replay = await check("reserve", starting);
  assert.equal(spare.uid, replay.uid);
  assert.equal(spare.expiresAt, replay.expiresAt);
  const lookup = {
    query: { reference: saved.id },
    headers: { "Idempotency-Key": starting.headers["Idempotency-Key"] },
  };
  assert.equal((await check("recoverHold", lookup)).uid, spare.uid);
  await check("recoverHold", { ...lookup, headers: attempt(), fail: 404 });
  const sparePath = { uid: spare.uid };
  await check("getHold", { path: sparePath });
  const previousHold = { "X-Anveio-Hold-Version": String(spare.holdVersion) };
  const switched = await check("changeHold", {
    path: sparePath,
    headers: { ...match(listed), ...previousHold },
    body: { ...select, slotStart: next },
  });
  await check("recoverHold", { ...lookup, fail: 404 });
  await check("reserve", { ...starting, fail: 409 });
  assert.equal(switched.holdVersion, spare.holdVersion + 1);
  await check("releaseHold", { path: sparePath, headers: previousHold, fail: 412 });
  await check("releaseHold", {
    path: sparePath,
    headers: { "X-Anveio-Hold-Version": String(switched.holdVersion) },
  });
  await check("getHold", { path: sparePath, fail: 404 });
  const held = await check("reserve", reserve);
  const proof = { ...attempt(), "X-Anveio-Reservation": held.uid };
  const booked = await check("book", {
    headers: proof,
    body: {
      ...select,
      start: first,
      attendee,
      location: { type: "link", index: 0 },
      reservationUid: held.uid,
    },
  });
  assert.equal(booked.status, "accepted");
  const findGuest = { search: attendee.email };
  const found = await check("searchCalendar", { body: findGuest });
  assert.ok(found.bookings.some((b) => b.uid === booked.uid));
  assert.equal(JSON.stringify(found).includes(attendee.email), false);
  const usedLink = await check("searchCalendar", { body: { search: saved.title } });
  assert.ok(!usedLink.links.some((e) => e.id === saved.id));
  await check("searchCalendar", { body: findGuest, anonymous: true, fail: 401 });
  await check("searchCalendar", { body: { search: "" }, badInput: true, fail: 422 });
  const rangeQuery = {
    startDate: from,
    endDate: from,
    timeZone: "UTC",
    dimension: "startTime",
    eventTypeId: saved.id,
  };
  const analytics = await check("reportMeetings", { body: rangeQuery });
  assert.equal(analytics.kpi.scheduled.count, 1);
  assert.equal(analytics.series[0].minutes, 30);
  const detailQuery = { ...rangeQuery, detail: { metric: "scheduled" } };
  const detailPage = await check("reportMeetings", { body: detailQuery });
  assert.equal(detailPage.meetings[0].uid, booked.uid);
  await check("reportMeetings", { body: detailQuery, anonymous: true, fail: 401 });
  const datesAway = { start: from, end: from };
  const impact = await check("reviewTimeOff", { body: datesAway });
  assert.ok(impact.meetings.some((b) => b.uid === booked.uid));
  await check("reviewTimeOff", { body: datesAway, anonymous: true, fail: 401 });
  assert.equal(booked.location, locations[0].link);
  const search = {
    view: "list",
    searchTerm: attendee.email,
    filters: [{ id: "eventTypeId", type: "multiSelect", value: [saved.id] }],
    columnVisibility: { location: true },
    pageSize: 10,
  };
  const page = await check("searchMeetings", { body: search });
  assert.ok(
    page.bookings.some((b) => b.uid === booked.uid && b.location === booked.location && !b.contact),
  );
  assert.ok(page.selectedLinks.some((e) => e.id === saved.id));
  const period = { view: "calendar", span: "Week", date: from, link: saved.id };
  const calendar = await check("searchMeetings", { body: period });
  assert.ok(calendar.bookings.some((b) => b.uid === booked.uid));
  assert.ok(calendar.links.some((e) => e.id === saved.id));
  assert.ok(
    (await check("searchMeetings", { body: { ...period, download: true } })).csv.includes(
      attendee.email,
    ),
  );
  await check("searchMeetings", { body: search, anonymous: true, fail: 401 });
  await check("searchMeetings", { body: { ...search, pageSize: 300 }, badInput: true, fail: 422 });
  assert.equal(
    (await check("recoverReceipt", { path, headers: proof })).receiptId,
    booked.receiptId,
  );
  await check("recoverReceipt", { path, headers: { ...proof, ...attempt() }, fail: 404 });
  await check("getOffer", { path, fail: 410 });
  await check("getInviteStatus", { path });
  const receipt = { "X-Anveio-Booking": booked.receiptId };
  await check("getReceipt", { headers: receipt });
  await check("getGuestOptions", { headers: receipt });
  await check("getSlots", { headers: receipt, query: { format: "time" } });
  const moveQuery = { bookingUidToReschedule: booked.uid, format: "range" };
  const asGuest = await check("getSlots", {
    query: moveQuery,
    headers: { ...receipt, ...match(booked) },
  });
  const asHost = await check("getSlots", {
    query: moveQuery,
    asOwner: true,
    headers: match(booked),
  });
  assert.deepEqual(asHost, asGuest);
  assert.ok(
    Object.values(asGuest)
      .flat()
      .some((slot) => slot.start === next),
  );
  const moved = await check("rescheduleAsGuest", {
    headers: { ...receipt, ...match(booked) },
    body: { start: next },
  });
  await check("listBookings", {
    query: { eventTypeIds: [saved.id], status: ["upcoming"], sortStart: "asc", limit: 1 },
  });
  const item = { uid: booked.uid };
  await check("getBooking", { path: item });
  const place = {
    path: item,
    headers: match(moved),
    body: { location: { type: "address", address: "Gallery entrance" }, notifyHosts: false },
  };
  const updatedPlace = await check("changeLocation", place);
  assert.equal((await check("getReceipt", { headers: receipt })).location, "Gallery entrance");
  await check("changeLocation", { ...place, fail: 412 });
  await check("changeLocation", {
    ...place,
    headers: match(updatedPlace),
    body: { location: { type: "link" } },
    badInput: true,
    fail: 422,
  });
  const { items } = await check("readActivity", { query: { view: "unread", limit: 5, page: 1 } });
  await check("readActivity", { query: { view: "count" } });
  await check("markActivity", {
    body: { seen: items.map(({ id, version }) => ({ id, version })) },
  });
  const review = await check("checkTimes", {
    query: {
      eventTypeId: saved.id,
      bookingUid: booked.uid,
      lengthInMinutes: booked.lengthInMinutes,
      start: [first, next],
    },
  });
  assert.deepEqual(
    review.map((x) => x.available),
    [true, false],
  );
  const replacement = await check("requestChange", {
    path: item,
    headers: match(updatedPlace),
    body: { options: [first] },
  });
  assert.deepEqual(replacement.replacementOptions, [first]);
  const alternatives = await check("getGuestOptions", { headers: receipt });
  assert.deepEqual(
    alternatives.options.map((x) => x.start),
    [first],
  );
  await check("cancelAsGuest", {
    headers: { ...receipt, ...match(replacement) },
    body: { cancellationReason: "Travel" },
  });
  await check("deleteInvite", { path });
  const link = await check("createLink", {
    body: {
      ...event,
      slug: "visit",
      confirmationPolicy: { type: "always" },
      bookingWindow: { type: "calendarDays", value: 60, rolling: true },
      bookerLayouts: { defaultLayout: "week", enabledLayouts: ["month", "week"] },
      calendarInvites: { guest: { mode: "standard" } },
    },
  });
  assert.deepEqual(link.layouts, ["week", "month"]);
  assert.equal(link.bookingWindow.rolling, true);
  assert.ok(!("calendarInvites" in link));
  const lid = { id: link.id };
  const byName = { username: "anveio", eventTypeSlug: "visit" };
  assert.equal(
    (
      await check("listLinks", {
        query: { username: "anveio", eventSlug: "visit", sortCreatedAt: "desc" },
      })
    )[0].id,
    link.id,
  );
  await check("getLink", { path: lid });
  await check("getDirectory", { path: { username: "anveio" } });
  const publicPath = { username: "anveio", slug: "visit" };
  const timeOff = await check("createAbsence", {
    body: { start: from, end: from, reason: "Private reason", notes: "Never public" },
  });
  assert.equal((await check("getPublicLink", { path: publicPath })).absences, undefined);
  const publicDay = await check("editAbsence", {
    path: { id: timeOff.id },
    headers: match(timeOff),
    body: { notice: { reason: "vacation", note: "Office closed" } },
  });
  const bookingPage = await check("getPublicLink", { path: publicPath });
  assert.deepEqual(bookingPage.layouts, ["week", "month"]);
  assert.deepEqual(bookingPage.brandColors, amended.bookingAppearance.brandColors);
  assert.equal(bookingPage.theme, "light");
  assert.equal(bookingPage.cornerStyle, "sharp");
  assert.equal(bookingPage.absences[0].note, "Office closed");
  assert.ok(!JSON.stringify(bookingPage).includes("Never public"));
  await check("deleteAbsence", { path: { id: timeOff.id }, headers: match(timeOff), fail: 412 });
  await check("deleteAbsence", { path: { id: timeOff.id }, headers: match(publicDay) });
  await check("getSlots", {
    query: {
      ...byName,
      start: from,
      end: last.slice(0, 10),
      format: "range",
      timeZone: "UTC",
      displayFrom: from,
      displayDays: 2,
    },
  });
  const parent = { parentId: link.id };
  const aliasKey = attempt();
  const alias = await check("createAlias", {
    path: parent,
    headers: aliasKey,
    body: { timeOptions: { starts: options, lengthInMinutes: 30 } },
  });
  const repeatedAlias = await check("createAlias", {
    path: parent,
    headers: aliasKey,
    body: { timeOptions: { starts: options, lengthInMinutes: 30 } },
  });
  assert.equal(repeatedAlias.id, alias.id);
  assert.equal((await check("listAliases", { path: parent })).length, 1);
  const a = { ...parent, id: alias.id };
  assert.equal(alias.linkId, alias.id);
  assert.ok(alias.bookingUrl.endsWith("/calendar/i/" + alias.id));
  const updatedAlias = await check("editAlias", {
    path: a,
    headers: match(alias),
    body: { maxUsageCount: 1 },
  });
  await check("getOffer", { path: { id: a.id } });
  const pending = await check("book", { body: { privateLinkId: a.id, attendee, start: first } });
  const uid = { uid: pending.uid };
  const confirmed = await check("confirmBooking", { path: uid, headers: match(pending), body: {} });
  const noted = await check("saveNote", {
    path: uid,
    headers: match(confirmed),
    body: { note: "Bring a sketchbook." },
  });
  const labeled = await check("saveBookingTags", {
    path: uid,
    headers: match(noted),
    body: { tags: ["Drawing"] },
  });
  assert.deepEqual(labeled.tags, ["Drawing"]);
  const matches = await check("listBookings", { query: { tag: "drawing" } });
  assert.equal(matches[0].uid, uid.uid);
  const requested = await check("requestChange", {
    path: uid,
    headers: match(labeled),
    body: { rescheduleReason: "Another time" },
  });
  const changed = await check("moveBooking", {
    path: uid,
    headers: match(requested),
    body: { start: next, lengthInMinutes: 30 },
  });
  assert.deepEqual(changed.tags, ["Drawing"]);
  await check("cancelBooking", { path: uid, headers: match(changed), body: {} });
  await check("deleteAlias", { path: a, headers: match(updatedAlias), fail: 412 });
  const [consumed] = await check("listAliases", { path: parent });
  assert.equal(consumed.usageCount, 1);
  assert.equal(consumed.isExpired, true);
  assert.equal((await check("deleteAlias", { path: a, headers: match(consumed) })).linkId, a.id);
  const another = await check("book", { body: { ...byName, attendee, start: first } });
  await check("declineBooking", {
    path: { uid: another.uid },
    headers: match(another),
    body: { reason: "Try again" },
  });
  await check("editLink", { path: lid, body: { bookingProposalCount: 2 } });
  for (const action of ["withdraw", "decline", "accept"]) {
    const receipt = await check("submitProposal", {
      body: { ...byName, attendee, starts: [first, next] },
      headers: attempt(),
    });
    const h = { "X-Anveio-Proposal": receipt.receiptId };
    await check("getGuestProposal", { headers: h });
    if (action === "withdraw") {
      await check("withdrawProposal", { headers: { ...h, ...match(receipt) } });
      continue;
    }
    const [row] = await check("listProposals", { query: { status: "open", limit: 1 } });
    const pick = { path: { id: row.id }, headers: match(row) };
    await check("getProposal", { path: pick.path });
    if (action === "decline")
      await check("rejectProposal", { ...pick, body: { reason: "Try again" } });
    else {
      const choice = await check("acceptProposal", { ...pick, body: { start: next } });
      await check("cancelBooking", { path: { uid: choice.uid }, body: {} });
    }
  }
  await check("deleteLink", { path: lid });
  const personal = await check("createLink", { body: { ...event, slug: "for-a-guest" } });
  const authorized = await check("getHostBooking", { path: { id: personal.id } });
  const hosts = await check("getHostOptions", { path: { eventTypeId: personal.id } });
  const host = { hostUserId: hosts.defaultHostUserId };
  assert.equal(host.hostUserId, "owner");
  const dates = {
    start: at(7).slice(0, 10),
    end: at(7).slice(0, 10),
    timeZone: "UTC",
    duration: 30,
    format: "range",
    eventTypeId: personal.id,
  };
  const regular = await check("getHostTimes", { path: host, query: dates });
  assert.ok(regular.slots[dates.start].some((s) => s.time === at(7, 11)));
  const expanded = await check("getHostOverrides", {
    path: host,
    query: { ...dates, allowConflicts: true },
  });
  const early = expanded.slots[dates.start].find((s) => s.start === at(7, 7));
  assert.deepEqual(early.overrideReasons, ["HOURS"]);
  const diagnostic = await check("explainTime", {
    path: { id: personal.id },
    query: { overrideHost: "owner", start: early.start, allowConflicts: true },
    headers: match(authorized),
  });
  assert.deepEqual(diagnostic.hosts[0].bypassed, early.overrideReasons);
  const regularMeeting = await check("bookForGuest", {
    path: host,
    headers: { ...match(authorized), ...attempt() },
    body: { eventTypeId: personal.id, start: at(7, 11), attendee },
  });
  const newTime = await check("moveForGuest", {
    path: { ...host, uid: regularMeeting.uid },
    headers: { ...match(regularMeeting), ...attempt() },
    body: { start: at(7, 13) },
  });
  const force = {
    path: host,
    body: {
      eventTypeId: personal.id,
      start: early.start,
      attendee,
      allowConflicts: true,
      expectedOverrides: early.overrideReasons,
    },
  };
  await check("bookWithOverrides", { ...force, headers: { "If-Match": "0" }, fail: 412 });
  await check("bookWithOverrides", {
    ...force,
    body: { ...force.body, expectedOverrides: [] },
    fail: 409,
  });
  const earlyBooking = await check("bookWithOverrides", {
    ...force,
    headers: { ...match(authorized), ...attempt() },
  });
  const request = {
    path: { ...host, uid: earlyBooking.uid },
    headers: { ...match(earlyBooking), ...attempt() },
    body: { start: at(7, 6), expectedOverrides: ["HOURS"] },
  };
  const movedEarlier = await check("moveWithOverrides", request);
  assert.deepEqual(await check("moveWithOverrides", request), movedEarlier);
  const logs = await check("getOverrideHistory", { path: { uid: earlyBooking.uid } });
  assert.equal(logs.items.length, 2);
  for (const item of [newTime, movedEarlier])
    await check("cancelBooking", { path: { uid: item.uid }, headers: match(item), body: {} });
  await check("deleteLink", { path: { id: personal.id } });
  await recurringContract(check, event, at, attendee);
  return done();
}
async function recurringContract(check, event, at, attendee) {
  const repeating = await check("createLink", {
    body: {
      ...event,
      slug: "studio-series",
      windowDays: 100,
      recurrence: { frequency: "weekly", interval: 1, occurrences: 3 },
    },
  });
  const review = await check("reserve", {
    body: { eventTypeId: repeating.id, slotStart: at(14), recurrenceCount: 3 },
  });
  const plan = {
    path: { uid: review.uid },
    headers: { "X-Anveio-Hold-Version": String(review.holdVersion) },
  };
  const alternatives = await check("seriesAlternatives", {
    ...plan,
    query: { occurrence: 2, date: at(22).slice(0, 10) },
  });
  assert.ok(alternatives.times.length);
  const revised = await check("changeSeries", {
    ...plan,
    body: { occurrence: 2, start: alternatives.times[0].start },
  });
  const batch = await check("book", {
    body: {
      eventTypeId: repeating.id,
      attendee,
      start: review.start,
      reservationUid: review.uid,
      recurrenceCount: 3,
      recurrenceStarts: revised.series.meetings.map((r) => r.start),
    },
  });
  const dates = await check("seriesReceipt", {
    headers: { "X-Anveio-Booking": batch.map((b) => b.receiptId).join(",") },
  });
  assert.equal(dates[1].start, alternatives.times[0].start);
  assert.equal(dates.length, 3);
}
