import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { handleCalendar } from "../src/calendar/api.server";
import { postgresStore, sqliteStore } from "../src/calendar/store.server";
import { calendarFile, csv } from "../src/calendar/ical";
import { clock, dayAt, instants, iso, wall, monthGrid } from "../src/calendar/time";
import { updateInventory } from "./calendar-coverage.mjs";
import eventCases from "./calendar-event.cases.mjs";
import routingCases from "./calendar-routing.cases.mjs";
import assignmentCases from "./calendar-assignment.cases.mjs";
import bookingViewsCases from "./calendar-bookingViews.cases.mjs";
import viewsCases from "./calendar-views.cases.mjs";
import connectionsCases from "./calendar-connections.cases.mjs";
import windowsCases from "./calendar-windows.cases.mjs";
import pickedCases from "./calendar-picked.cases.mjs";
import schedulesCases from "./calendar-schedules.cases.mjs";
import teamsCases from "./calendar-teams.cases.mjs";
import sequencesCases from "./calendar-sequences.cases.mjs";
import gridCases from "./calendar-grid.cases.mjs";
import seatsCases from "./calendar-seats.cases.mjs";
import discoverCases from "./calendar-discover.cases.mjs";
import actionsCases from "./calendar-actions.cases.mjs";
import insightsCases from "./calendar-insights.cases.mjs";
import offerCases from "./calendar-offer.cases.mjs";
import proposalCases from "./calendar-proposal.cases.mjs";
import optimizedCases from "./calendar-optimized.cases.mjs";
import policyCases from "./calendar-policy.cases.mjs";
import templatesCases from "./calendar-templates.cases.mjs";
import fieldsCases from "./calendar-fields.cases.mjs";
import defaultsCases from "./calendar-defaults.cases.mjs";
import rosterCases from "./calendar-roster.cases.mjs";
import audienceCases from "./calendar-audience.cases.mjs";
import imagesCases, { mediaPostgres } from "./calendar-images.cases.mjs";
import { calendarDocument } from "../src/calendar/document.server";
import previewCases from "./calendar-preview.cases.mjs";
import recoveryCases from "./calendar-recovery.cases.mjs";
import { checkedStore } from "../src/calendar/checkedStore.server";
import providerCases, { providerPostgres } from "./calendar-provider.cases.mjs";
import sessionCases from "./calendar-session.cases.mjs";
import statusCases from "./calendar-status.cases.mjs";
import lostCases from "./calendar-lost.cases.mjs";
import agendaCases from "./calendar-agenda.cases.mjs";
import icalCases from "./calendar-ical.cases.mjs";
import reuseCases from "./calendar-reuse.cases.mjs";
import findCases from "./calendar-find.cases.mjs";
import preferencesCases from "./calendar-preferences.cases.mjs";
import setupCases from "./calendar-setup.cases.mjs";
import copiesCases, { copiesPostgres } from "./calendar-copies.cases.mjs";
import { measureCalendar } from "./calendar-scale.cases.mjs";
import snapshotsCases, { snapshotsPostgres } from "./calendar-snapshots.cases.mjs";
import limitsCases from "./calendar-limits.cases.mjs";
import navigationCases from "./calendar-navigation.cases.mjs";
import appearanceCases from "./calendar-appearance.cases.mjs";
import alternativesCases, { alternativesPostgres } from "./calendar-alternatives.cases.mjs";
import activityCases from "./calendar-activity.cases.mjs";
import contractCases from "./calendar-contract.cases.mjs";
import draftCases, { draftPostgres } from "./calendar-draft.cases.mjs";
import holdCases, { holdPostgres } from "./calendar-hold.cases.mjs";
import placesCases from "./calendar-places.cases.mjs";
import networkCases from "./calendar-network.cases.mjs";
import descriptionCases from "./calendar-description.cases.mjs";
import replacementCases from "./calendar-replacement.cases.mjs";
import updatesCases from "./calendar-updates.cases.mjs";
import personalQueryCases from "./calendar-personalQuery.cases.mjs";
import moveLengthCases from "./calendar-moveLength.cases.mjs";
import weekStartCases from "./calendar-weekStart.cases.mjs";
import ownerClockCases from "./calendar-ownerClock.cases.mjs";
import hostReviewCases from "./calendar-hostReview.cases.mjs";
import weeklyCases from "./calendar-weekly.cases.mjs";
import labelsCases from "./calendar-labels.cases.mjs";
import repeatsCases from "./calendar-repeats.cases.mjs";
import recurrenceCases from "./calendar-recurrence.cases.mjs";
import travelCases from "./calendar-travel.cases.mjs";
import absencesCases from "./calendar-absences.cases.mjs";
import comparisonCases from "./calendar-comparison.cases.mjs";
import lifecycleCases from "./calendar-life.cases.mjs";
import horizonCases from "./calendar-horizon.cases.mjs";
import scenariosCases from "./calendar-scenarios.cases.mjs";

const successful = new Set();
afterAll(() => {
  if (process.env.CALENDAR_COVERAGE) updateInventory(successful);
});
let env, now;
const site = "http://127.0.0.1:4268";
const first = "2027-01-04T16:00:00.000Z",
  next = "2027-01-05T16:00:00.000Z";
const event = { title: "Design review", lengthInMinutes: 30 };
const request = { ...event, options: [first, next], timeZone: "America/Los_Angeles" };
const person = { email: "GUEST@example.test", name: "Alex", timeZone: "Asia/Kathmandu" };
const booking = (id, start = first) => ({ start, eventTypeId: id, attendee: person });
async function call(path, method = "GET", body, extra = {}, environment = env) {
  const headers = new Headers({ "content-type": "application/json", ...extra });
  if (path.startsWith("!")) headers.set("x-anveio-workspace", "local");
  if (body instanceof FormData) headers.delete("content-type");
  const req = new Request(site + "/calendar/api/v2/" + path.replace(/^!/, ""), {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const res = await handleCalendar(req, environment);
  if (res.ok) successful.add(method + " /v2/" + path.replace(/^!/, "").split("?")[0]);
  return res;
}
async function ok(...args) {
  const res = await call(...args);
  const result = await res.json();
  expect(result.error).toBeUndefined();
  expect(res.ok).toBe(true);
  return result.data;
}
const post = (p, b, h) => ok(p, "POST", b, h);
const makeInvite = async (custom = {}) => post("!invites", { ...request, ...custom });
const fixture = {
  call,
  ok,
  post,
  makeInvite,
  request,
  event,
  person,
  booking,
  first,
  next,
  setNow: (t) => {
    now = Date.parse(t);
  },
  advance: (minutes) => {
    now += minutes * 60000;
  },
};
beforeEach(() => {
  now = Date.parse("2027-01-01T00:00:00Z");
  env = { store: sqliteStore(":memory:"), now: () => now, origin: site, local: true };
});
afterEach(async () => {
  await env.store.close();
});

it("follows the 2026f Havana correction without changing adjoining folds", () => {
  for (const name of ["America/Havana", "Cuba"]) {
    expect(instants("2026-11-01", "00:30", name).map(iso)).toEqual(["2026-11-01T04:30:00.000Z"]);
    expect(instants("2027-03-14", "00:30", name).map(iso)).toEqual(["2027-03-14T04:30:00.000Z"]);
    expect(clock("2027-01-01T04:00:00Z", name, true)).toBe("00:00");
    expect(instants("2027-11-07", "00:30", name).map(iso)).toEqual([
      "2027-11-07T04:30:00.000Z",
      "2027-11-07T05:30:00.000Z",
    ]);
  }
  for (const time of ["24:00", "7:00", "xx:00", "", ":30", "23:60"]) {
    expect(instants("2027-03-14", time, "America/Los_Angeles")).toEqual([]);
  }
});

describe("one-off invitations", () => {
  it("offers only the selected UTC instants and redacts private details", async () => {
    const e = await makeInvite({
      location: "Private room",
      hideLocation: true,
      description: "Check-in",
    });
    expect((await ok("public/anveio")).events).toEqual([]);
    const info = await ok("i/" + e.id);
    expect(info.options.map((x) => x.start)).toEqual(request.options);
    expect(JSON.stringify(info)).not.toContain("Private room");
    expect((await call("bookings", "POST", booking(e.id, "2027-01-04T16:05:00Z"))).status).toBe(
      409,
    );
    const saved = await post("bookings", booking(e.id));
    expect(saved.location).toBe("Private room");
    expect(saved.attendee.email).toBe("guest@example.test");
    expect(saved).not.toHaveProperty("history");
    const used = await call("i/" + e.id);
    expect(used.status).toBe(410);
    expect(await used.text()).not.toContain("guest@example");
    expect((await ok("!workspace")).bookings[0].uid).toBe(saved.uid);
  });
  it("commits one winner across two different choices and safely replays the winner", async () => {
    const { id } = await makeInvite();
    const key = { "idempotency-key": crypto.randomUUID() };
    const replies = await Promise.all(
      [first, next].map((t) => call("bookings", "POST", booking(id, t), key)),
    );
    expect(replies.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
    const saved = (await replies.find((r) => r.ok).json()).data;
    expect((await post("bookings", booking(id, saved.start), key)).uid).toBe(saved.uid);
    expect((await call("bookings", "POST", booking(id, next))).status).toBe(410);
    expect(await ok("!bookings")).toHaveLength(1);
  });
  it("handles empty, duplicate, malformed, excessive, past, and offset dates", async () => {
    for (const options of [
      [],
      [first, first],
      [first, next, "2027-01-07T01:00:00Z", "2027-01-07T02:00:00Z"],
      ["2027-02-30T01:00:00Z"],
      ["2027-01-01T01:00:00"],
      ["2026-11-06T17:00:00Z"],
      ["bad"],
    ]) {
      expect((await call("!invites", "POST", { ...event, options })).status).toBe(422);
    }
    expect((await makeInvite({ options: ["2027-01-04T08:00:00-08:00"] })).options).toEqual([first]);
    expect((await call("!invites", "POST", { ...request, timeZone: "Moon/Base" })).status).toBe(
      422,
    );
    expect((await call("!invites", "POST", { ...request, lengthInMinutes: 0 })).status).toBe(422);
  });
  it("rechecks expiry and trims elapsed times", async () => {
    const e = await makeInvite({ holdOptions: false });
    const exp = await makeInvite({ expiresAt: "2027-01-02T16:00:00Z" });
    now = Date.parse(first);
    expect((await ok("i/" + e.id)).options.map((x) => x.start)).toEqual([next]);
    expect((await call("bookings", "POST", booking(exp.id, next))).status).toBe(410);
    now = Date.parse(next);
    expect((await call("i/" + e.id)).status).toBe(410);
  });
  it("keeps a link closed through reschedule and cancellation, checks stale versions", async () => {
    const e = await makeInvite();
    const b = await post("bookings", booking(e.id));
    const h = { "x-anveio-booking": b.receiptId };
    expect((await call("guest", "GET", undefined, { "x-anveio-booking": b.uid })).status).toBe(404);
    await post("!bookings/" + b.uid + "/note", { note: "Internal" });
    expect(JSON.stringify(await ok("guest", "GET", undefined, h))).not.toContain("Internal");
    expect((await call("guest/cancel", "POST", {}, { ...h, "if-match": "1" })).status).toBe(412);
    expect((await post("guest/reschedule", { start: next }, h)).start).toBe(next);
    expect((await post("guest/cancel", { cancellationReason: "Changed plans" }, h)).status).toBe(
      "cancelled",
    );
    expect((await call("i/" + e.id)).status).toBe(410);
    expect((await call("guest/confirm", "POST", {}, h)).status).toBe(403);
  });
  it("blocks overlap across links but permits touching meetings", async () => {
    const a = await makeInvite({ holdOptions: false });
    const b = await makeInvite({
      holdOptions: false,
      options: ["2027-01-04T16:15:00Z", "2027-01-04T16:30:00Z"],
    });
    await post("bookings", booking(a.id));
    expect((await ok("i/" + b.id)).options).toHaveLength(1);
    expect((await call("bookings", "POST", booking(b.id, b.options[0]))).status).toBe(409);
    await post("bookings", booking(b.id, b.options[1]));
  });
  it("respects pending review, declines and private location", async () => {
    const e = await makeInvite({
      confirmationPolicy: { type: "always" },
      location: "secret",
      hideLocation: true,
    });
    const b = await post("bookings", booking(e.id));
    expect(b.status).toBe("pending");
    expect(b.location).not.toBe("secret");
    expect((await post("!bookings/" + b.uid + "/confirm", {})).status).toBe("accepted");
    expect((await call("!bookings/" + b.uid + "/decline", "POST", {})).status).toBe(409);
  });
});
describe("links and schedules", () => {
  it("supports weekly rules, split windows, a day off, OOO and busy times", async () => {
    const schedule = await post("!schedules", {
      name: "West",
      timeZone: "America/Los_Angeles",
      availability: [
        { days: ["Monday"], startTime: "08:00", endTime: "09:30" },
        { days: ["Monday"], startTime: "13:00", endTime: "14:00" },
      ],
      overrides: [
        { date: "2027-01-05", startTime: "08:00", endTime: "08:30" },
        { date: "2027-01-11", startTime: "00:00", endTime: "00:00" },
      ],
    });
    const e = await post("!event-types", { ...event, scheduleId: schedule.id });
    expect((await call("!schedules/" + schedule.id, "DELETE")).status).toBe(409);
    await post("!busy", { start: first, end: "2027-01-04T17:00:00Z" });
    await post("!me/ooo", { start: "2027-01-05", end: "2027-01-05" });
    const days = await ok(
      "slots?eventTypeId=" + e.id + "&start=2027-01-04&end=2027-01-11&format=range",
    );
    expect(Object.keys(days)).toEqual(["2027-01-04"]);
    expect(days["2027-01-04"].map((x) => x.start)).toEqual([
      "2027-01-04T17:00:00.000Z",
      "2027-01-04T21:00:00.000Z",
      "2027-01-04T21:30:00.000Z",
    ]);
    expect((await call("bookings", "POST", booking(e.id, next))).status).toBe(409);
  });
  it("enforces a consumable alias and booking limits", async () => {
    const e = await post("!event-types", {
      ...event,
      hidden: true,
      bookingLimitsCount: { day: 1 },
    });
    const l = await post("!event-types/" + e.id + "/private-links", {});
    expect((await ok("i/" + l.id)).username).toBe("");
    await post("bookings", { attendee: person, start: first, privateLinkId: l.id });
    expect((await call("i/" + l.id)).status).toBe(410);
    expect((await call("bookings", "POST", booking(e.id, "2027-01-04T11:00:00Z"))).status).toBe(
      409,
    );
    expect((await ok("public/anveio")).events).toHaveLength(0);
    expect((await ok("public/anveio/design-review")).title).toBe(event.title);
  });
  it("expires reservations and requires an exact matching hold", async () => {
    const e = await makeInvite();
    const hold = await post("slots/reservations", { eventTypeId: e.id, slotStart: first });
    expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
    expect(
      (await call("bookings", "POST", { ...booking(e.id, next), reservationUid: hold.uid })).status,
    ).toBe(409);
    now += 6 * 60000;
    expect((await call("slots/reservations/" + hold.uid)).status).toBe(404);
    await post("bookings", booking(e.id));
  });
  it("accepts seated bookings up to capacity, frees a cancelled seat", async () => {
    const e = await post("!event-types", {
      ...event,
      seats: { seatsPerTimeSlot: 2, showAvailabilityCount: true },
    });
    const b = await post("bookings", booking(e.id));
    const other = (n) => ({
      ...booking(e.id),
      attendee: { ...person, email: n + "@example.test" },
    });
    await post("bookings", other(2));
    expect((await call("bookings", "POST", other(3))).status).toBe(409);
    await post("!bookings/" + b.uid + "/cancel", {});
    await post("bookings", other(3));
  });
  it("rolls back the entire recurring series on a later conflict", async () => {
    const e = await post("!event-types", {
      ...event,
      recurrence: { frequency: "weekly", occurrences: 3 },
    });
    const busy = await post("!busy", {
      start: "2027-01-11T16:00:00Z",
      end: "2027-01-11T17:00:00Z",
    });
    expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
    expect(await ok("!bookings")).toEqual([]);
    await ok("!busy/" + busy.id, "DELETE");
    const series = await post("bookings", booking(e.id));
    expect(series).toHaveLength(3);
    await post("!bookings/" + series[1].uid + "/cancel", { cancelSubsequentBookings: true });
    expect(await ok("!bookings?status=cancelled")).toHaveLength(2);
  });
  it("allocates two independent round-robin hosts, blocks a collective conflict", async () => {
    const scheduleId = (await ok("!schedules/default")).id;
    const hosts = await Promise.all(
      ["Alex", "Ali"].map((name) => post("!hosts", { name, scheduleId })),
    );
    const hostIds = hosts.map((h) => h.id);
    const e = await post("!event-types", { ...event, mode: "roundRobin", hostIds });
    const both = await post("!event-types", {
      ...event,
      slug: "both",
      mode: "collective",
      hostIds,
    });
    const b = await post("bookings", booking(e.id));
    expect((await call("bookings", "POST", booking(both.id))).status).toBe(409);
    expect((await post("bookings", booking(e.id, next))).hostNames).not.toEqual(b.hostNames);
    expect(
      (await post("bookings", booking(both.id, "2027-01-06T15:00:00Z"))).hostNames,
    ).toHaveLength(2);
  });
  it("validates conditional fields, identity and guests on the server", async () => {
    const e = await makeInvite({
      bookingFields: [
        {
          slug: "topic",
          label: "Topic",
          type: "select",
          required: true,
          options: ["Review", "Other"],
        },
        {
          slug: "detail",
          type: "text",
          label: "Details",
          required: true,
          when: { field: "topic", equals: "Other" },
        },
      ],
    });
    const input = { ...booking(e.id), bookingFieldsResponses: { topic: "Other" } };
    expect((await call("bookings", "POST", input)).status).toBe(422);
    input.bookingFieldsResponses.detail = "Please bring the drawing.";
    expect(
      (await call("bookings", "POST", { ...input, guests: ["guest@example.test"] })).status,
    ).toBe(422);
    await post("bookings", input);
  });
});
describe("calendar boundaries", () => {
  it("does not default to an owner, accept off-origin writes, or leak workspace data", async () => {
    expect((await call("workspace")).status).toBe(401);
    expect(
      (await call("!workspace", "GET", undefined, { origin: "https://other.example" })).status,
    ).toBe(403);
    expect(
      (await call("!invites", "POST", request, { "sec-fetch-site": "cross-site" })).status,
    ).toBe(403);
    expect((await call("!workspace", "GET", undefined, {}, { ...env, local: false })).status).toBe(
      401,
    );
    expect((await call("!workspace")).headers.get("cache-control")).toContain("no-store");
    expect(
      (await call("!invites", "POST", { ...request, description: "x".repeat(70000) })).status,
    ).toBe(413);
  });
  it("persists a consumed link across a database restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "calendar-test-"));
    try {
      await env.store.close();
      const file = join(dir, "calendar.sqlite");
      env.store = sqliteStore(file);
      const e = await makeInvite();
      await post("bookings", booking(e.id));
      await env.store.close();
      env.store = sqliteStore(file);
      expect((await call("i/" + e.id)).status).toBe(410);
      expect(await ok("!bookings")).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("round trips fractional offsets, skipped, and repeated local times", () => {
    expect(instants("2027-03-14", "02:30", "America/Los_Angeles")).toEqual([]);
    const times = instants("2027-11-07", "01:30", "America/Los_Angeles");
    expect(times.map(iso)).toEqual(["2027-11-07T08:30:00.000Z", "2027-11-07T09:30:00.000Z"]);
    expect(wall(times[0], "Asia/Kathmandu").time).toBe("14:15");
    expect(dayAt("2028-02-28", 1)).toEqual("2028-02-29");
  });
  it("folds iCalendar lines and neutralizes property and CSV injection", async () => {
    const e = await makeInvite({
      title: "話".repeat(65),
      description: "One; two, three\r\nATTENDEE:fake@example.test",
    });
    const b = await post("bookings", booking(e.id));
    const text = calendarFile(b);
    expect(text.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    expect(text).not.toContain("\r\nATTENDEE:");
    expect(text).not.toContain(b.receiptId);
    expect(text).toContain(b.uid + "@anveio.com");
    expect(text).toContain("DTSTART:20270104T160000Z");
    expect(csv([["=3+2"]])).toBe('"\'=3+2"');
  });
});
describe("organizer API", () => {
  it("maintains an organizer, limits, availability and out of office", async () => {
    expect((await ok("!me")).username).toBe("anveio");
    expect((await ok("!me", "PATCH", { name: "West Coast", username: "west" })).name).toBe(
      "West Coast",
    );
    expect((await ok("timezones")).includes("UTC")).toBe(true);
    await ok("!me/booking-limits", "PATCH", { perYear: 25 });
    expect((await ok("!me/booking-limits")).perYear).toBe(25);
    const cleared = await call("!me/booking-limits", "DELETE");
    expect(cleared.status).toBe(204);
    expect(await cleared.text()).toBe("");
    expect((await ok("!me/booking-limits")).perYear).toBe(0);
    const schedule = await post("!schedules", { name: "Evenings", timeZone: "Asia/Dhaka" });
    expect(await ok("!schedules")).toHaveLength(2);
    const path = "!schedules/" + schedule.id;
    await ok(path, "PATCH", { name: "Mornings" });
    expect((await ok(path)).name).toBe("Mornings");
    const vacation = await post("!me/ooo", {
      start: "2027-01-01",
      end: "2027-01-07",
      scheduleId: schedule.id,
    });
    await ok("!me/ooo/" + vacation.id, "PATCH", { reason: "Holiday" });
    expect((await ok("!me/ooo"))[0].reason).toBe("Holiday");
    await ok("!me/ooo/" + vacation.id, "DELETE");
    await ok(path, "DELETE");
    expect(await ok("!schedules")).toHaveLength(1);
  });
  it("manages a reusable link, its questions and private aliases", async () => {
    const e = await post("!event-types", event);
    const path = "!event-types/" + e.id;
    expect(await ok("!event-types?eventSlug=design-review")).toHaveLength(1);
    expect((await ok(path)).id).toBe(e.id);
    expect((await ok(path + "/scheduling-config")).schedule.isDefault).toBe(true);
    expect((await ok(path, "PATCH", { hidden: true })).hidden).toBe(true);
    const fields = path + "/booking-fields";
    const question = { type: "textarea", label: "Brief", slug: "brief" };
    await ok(fields, "PUT", { bookingFields: [question] });
    await post(fields, { bookingFields: [{ ...question, slug: "goals", label: "Goals" }] });
    await ok(fields, "PATCH", { bookingFields: [{ slug: "goals", required: true }] });
    expect((await ok(fields))[1].required).toBe(true);
    await ok(fields + "/brief", "DELETE");
    expect(await ok(fields)).toHaveLength(1);
    const aliases = path + "/private-links";
    const alias = await post(aliases, { maxUsageCount: 3 });
    await ok(aliases + "/" + alias.id, "PATCH", { maxUsageCount: 2 });
    expect((await ok(aliases))[0].maxUsageCount).toBe(2);
    await ok(aliases + "/" + alias.id, "DELETE");
    expect((await call("i/" + alias.id)).status).toBe(404);
    await ok(path, "DELETE");
    expect(await ok("!event-types")).toHaveLength(0);
    const invite = await makeInvite();
    expect((await ok("!links/" + invite.id)).id).toBe(invite.id);
    await ok("!links/" + invite.id, "DELETE");
    expect(await ok("!invites")).toHaveLength(0);
  });
  it("keeps private aliases opaque on holds, bookings and changes", async () => {
    const e = await post("!event-types", { ...event, hidden: true });
    const alias = await post("!event-types/" + e.id + "/private-links", {});
    const ref = { privateLinkId: alias.id };
    const hold = await post("slots/reservations", { ...ref, slotStart: first });
    const path = "slots/reservations/" + hold.uid;
    expect(await ok(path)).toEqual(hold);
    const another = await ok(path, "PATCH", { ...ref, slotStart: next });
    expect(another.start).toBe(next);
    expect(another).not.toHaveProperty("hostIds");
    await ok(path, "DELETE");
    const b = await post("bookings", { ...ref, attendee: person, start: first });
    const options = await ok("guest/options", "GET", undefined, {
      "x-anveio-booking": b.receiptId,
    });
    const projection = JSON.stringify([hold, b, options, another]);
    expect(projection).not.toContain(e.id);
    expect(projection).not.toContain(e.slug);
    expect((await call("i/" + alias.id)).status).toBe(410);
  });
  it("reviews a request, edits guests and location, reports, filters, and attendance", async () => {
    const e = await post("!event-types", { ...event, confirmationPolicy: { type: "always" } });
    const b = await post("bookings", booking(e.id));
    const later = await post("bookings", booking(e.id, next));
    const path = "!bookings/" + b.uid;
    const other = "!bookings/" + later.uid;
    await post(other + "/decline", { reason: "Conflict" });
    await post(path + "/confirm", {});
    await ok(path + "/location", "PATCH", { location: "Studio 2" });
    await post(path + "/guests", { guests: ["two@example.test"] });
    await post(path + "/attendees", { email: "three@example.test" });
    expect((await ok(path + "/attendees/1")).email).toBe("two@example.test");
    expect(await ok(path + "/attendees")).toHaveLength(3);
    expect((await ok(path + "/calendar-links")).google).toContain("Studio+2");
    await post(path + "/request-reschedule", { reason: "Change" });
    await post(path + "/reschedule", { start: next });
    expect((await ok(path)).start).toBe(next);
    const page = await (await call("!bookings?limit=1")).json();
    expect(page.pagination.totalItems).toBe(2);
    expect((await ok("!bookings?cursor=" + page.pagination.nextCursor))[0].uid).not.toBe(
      page.data[0].uid,
    );
    now = Date.parse(next);
    await post(path + "/mark-absent", { absent: true });
    expect((await post("!insights/bookings/kpi-stats", {})).absent).toBe(1);
    expect((await post("!insights/bookings/event-trends", {}))[0][1]).toBe(1);
    expect(await post("!insights/bookings/average-duration", {})).toBe(30);
    expect(await post("!insights/bookings/members", {})).toEqual([["Anveio", 1]]);
  });
  it("uses distinct hosts for simultaneous round robin bookings", async () => {
    const scheduleId = (await ok("!schedules/default")).id;
    const hostIds = await Promise.all(
      ["A", "B"].map(async (name) => (await post("!hosts", { name, scheduleId })).id),
    );
    const e = await post("!event-types", { ...event, mode: "roundRobin", hostIds });
    const firstPerson = await post("bookings", booking(e.id));
    const secondPerson = await post("bookings", {
      ...booking(e.id),
      attendee: { ...person, email: "two@example.test" },
    });
    expect(firstPerson.hostNames).not.toEqual(secondPerson.hostNames);
    expect(
      (
        await call("bookings", "POST", {
          ...booking(e.id),
          attendee: { ...person, email: "three@example.test" },
        })
      ).status,
    ).toBe(409);
  });
  it("applies profile caps in the organizer zone and a rolling horizon to series starts", async () => {
    await ok("!me", "PATCH", { timeZone: "America/Los_Angeles", bookingLimitsCount: { day: 1 } });
    const e = await makeInvite();
    const another = await makeInvite({ options: ["2027-01-05T02:00:00Z"] });
    await post("bookings", booking(e.id));
    expect((await ok("i/" + another.id)).options).toEqual([]);
    const series = await post("!event-types", {
      ...event,
      windowDays: 6,
      recurrence: { frequency: "weekly", occurrences: 4 },
    });
    expect(await post("bookings", booking(series.id, next))).toHaveLength(4);
  });
});
describe("organizer contacts", () => {
  it("requires a deliberate save, supports filtering, tags, notes and history", async () => {
    const e = await makeInvite();
    const b = await post("bookings", booking(e.id));
    expect(await ok("!contacts")).toEqual([]);
    expect((await ok("!contacts/suggestions"))[0].email).toBe(b.attendee.email);
    expect(await ok("!contacts/recently-met")).toEqual([]);
    const tag = await post("!contacts/tags", { name: "Design" });
    expect(await ok("!contacts/tags")).toEqual([tag]);
    const saved = await post("!contacts", { name: person.name, email: person.email });
    const path = "!contacts/" + saved.id;
    await ok(path, "PATCH", { note: "Internal", isFavorite: true });
    expect(await ok(path + "/note")).toEqual({ note: "Internal" });
    expect(await ok("!contacts/suggestions")).toHaveLength(0);
    expect((await ok(path + "/history"))[0].uid).toBe(b.uid);
    expect(await ok("!contacts?isFavorite=true&search=ale")).toHaveLength(1);
    await post(path + "/tags", { tagId: tag.id });
    expect(await ok("!contacts?tagIds=" + tag.id)).toHaveLength(1);
    await ok(path + "/tags/" + tag.id, "DELETE");
    expect(await ok("!contacts?tagIds=" + tag.id)).toHaveLength(0);
    expect((await call("contacts")).status).toBe(401);
    expect((await call("!contacts", "POST", { email: b.attendee.email })).status).toBe(409);
    expect((await call("!contacts", "POST", {})).status).toBe(422);
    expect(
      JSON.stringify(await ok("guest", "GET", undefined, { "x-anveio-booking": b.receiptId })),
    ).not.toContain("Internal");
    now = Date.parse(b.end);
    expect((await ok("!contacts/recently-met"))[0].meetings).toBe(1);
    await ok(path, "DELETE");
    expect(await ok("!bookings")).toHaveLength(1);
    await post("!contacts/suggestions/dismissals", { email: b.attendee.email });
    expect(await ok("!contacts/suggestions")).toHaveLength(0);
  });
});
describe("workflows and local webhook previews", () => {
  const all = { isActiveOnAllEventTypes: true };
  const reminder = {
    name: "Tomorrow",
    activation: all,
    trigger: { type: "beforeEvent", offset: { value: 1, unit: "day" } },
    steps: [
      {
        action: "email_attendee",
        message: {
          subject: "{{title}} tomorrow",
          text: "Hello {{attendee.name}}, see you at {{time}}",
        },
      },
    ],
  };
  const hook = {
    active: true,
    subscriberUrl: "https://local.example.test/calendar",
    triggers: [
      "BOOKING_CREATED",
      "BOOKING_RESCHEDULED",
      "BOOKING_CANCELLED",
      "MEETING_STARTED",
      "MEETING_ENDED",
    ],
  };
  it("ties a reminder to the accepted time and invalidates obsolete work", async () => {
    const w = await post("!workflows", reminder);
    const path = "!workflows/" + w.id;
    expect(await ok("!workflows")).toHaveLength(1);
    expect((await ok(path)).steps[0].stepNumber).toBe(1);
    expect((await ok(path + "/condition-fields")).fields.map((f) => f.field)).toContain(
      "attendee.email",
    );
    expect((await ok(path, "PATCH", { name: "Reminder" })).name).toBe("Reminder");
    const e = await makeInvite();
    const key = { "idempotency-key": crypto.randomUUID() };
    const b = await post("bookings", booking(e.id), key);
    await post("bookings", booking(e.id), key);
    const previews = await ok("!outbox");
    expect(previews).toHaveLength(1);
    expect(previews[0]).toMatchObject({
      status: "scheduled",
      dueAt: "2027-01-03T16:00:00.000Z",
      subject: "Design review tomorrow",
    });
    expect(previews[0].content).toContain("Hello Alex");
    expect(JSON.stringify(previews)).not.toContain(b.receiptId);
    await post("!bookings/" + b.uid + "/reschedule", { start: next });
    expect(await ok("!outbox?status=cancelled")).toHaveLength(1);
    expect((await ok("!outbox?status=scheduled"))[0].dueAt).toBe("2027-01-04T16:00:00.000Z");
    await post("!bookings/" + b.uid + "/cancel", {});
    expect(await ok("!outbox?status=cancelled")).toHaveLength(2);
    expect(await ok("!outbox?status=scheduled")).toHaveLength(0);
    await ok(path, "DELETE");
    expect(await ok("!workflows")).toHaveLength(0);
  });
  it("gates actions by answers and suppresses unapproved reminders", async () => {
    const tag = await post("!contacts/tags", { name: "Review" });
    const e = await makeInvite({
      confirmationPolicy: { type: "always" },
      bookingFields: [{ slug: "topic", type: "text", label: "Topic" }],
    });
    await post("!workflows", reminder);
    await post("!workflows", {
      name: "Contacts",
      trigger: { type: "newEvent" },
      activation: { isActiveOnAllEventTypes: false, activeOnEventTypeIds: [e.id] },
      steps: [
        {
          action: "filter",
          conditions: [{ field: "answers.topic", operator: "equal", values: ["team"] }],
        },
        { action: "add_to_contacts", tagIds: [tag.id] },
        { action: "email_host", message: { subject: "Review", text: "{{answers.topic}}" } },
      ],
    });
    const b = await post("bookings", {
      ...booking(e.id),
      bookingFieldsResponses: { topic: "Team" },
    });
    expect(await ok("!outbox")).toHaveLength(0);
    await post("!bookings/" + b.uid + "/confirm", {});
    expect(await ok("!outbox")).toHaveLength(3);
    expect((await ok("!contacts"))[0].tagIds).toContain(tag.id);
    now += 3 * 86400000;
    expect(await ok("!outbox?status=preview")).toHaveLength(3);
    expect((await call("outbox")).status).toBe(401);
  });
  it("previews event-specific and workspace payloads with no actual delivery", async () => {
    const e = await makeInvite();
    const base = "!event-types/" + e.id + "/webhooks";
    const local = await post(base, hook);
    expect(await ok(base)).toHaveLength(1);
    const path = base + "/" + local.id;
    await ok(path, "PATCH", { payloadTemplate: "{{trigger}} {{title}}" });
    expect((await ok(path)).version).toBe(2);
    const global = await post("!webhooks", hook);
    expect(await ok("!webhooks")).toHaveLength(1);
    const endpoint = "!webhooks/" + global.id;
    expect((await ok(endpoint)).active).toBe(true);
    await ok(endpoint, "PATCH", { triggers: ["BOOKING_CREATED", "OOO_CREATED"] });
    const b = await post("bookings", booking(e.id));
    await post("!me/ooo", { start: "2027-01-08", end: "2027-01-08", notes: "Personal details" });
    const summary = await ok(endpoint + "/deliveries");
    expect(summary.map((x) => x.attempts)).toEqual([0, 0]);
    const previews = await ok("!outbox");
    expect(previews).toHaveLength(5);
    expect(previews.some((p) => p.content === "BOOKING_CREATED Design review")).toBe(true);
    expect(JSON.stringify(previews)).not.toContain("Personal details");
    expect(JSON.stringify(previews)).not.toContain(b.receiptId);
    await ok(path, "DELETE");
    expect(await ok("!outbox?status=scheduled")).toHaveLength(0);
    await post(base, hook);
    expect((await ok(base, "DELETE")).deleted).toBe(1);
    await ok(endpoint, "DELETE");
    expect(await ok("!webhooks")).toHaveLength(0);
    for (const url of [
      "file:///tmp",
      "http://example.test",
      "https://example.test/?token=test",
      "https://user@example.test/",
    ]) {
      expect((await call("!webhooks", "POST", { ...hook, subscriberUrl: url })).status).toBe(422);
    }
  });
  it("rolls back previews and contact updates with a conflicting series", async () => {
    await post("!workflows", {
      name: "Save",
      activation: all,
      trigger: { type: "newEvent" },
      steps: [{ action: "add_to_contacts" }],
    });
    await post("!webhooks", hook);
    const e = await post("!event-types", {
      ...event,
      recurrence: { frequency: "weekly", occurrences: 3 },
    });
    await post("!busy", { start: "2027-01-11T16:00:00Z", end: "2027-01-11T17:00:00Z" });
    expect((await call("bookings", "POST", booking(e.id))).status).toBe(409);
    expect(await ok("!outbox")).toHaveLength(0);
    expect(await ok("!contacts")).toHaveLength(0);
  });
});
eventCases(fixture);
it("keeps five weeks around a late-month selection across new year", () => {
  const { dates, offset } = monthGrid("2026-12-01", "2026-12-27", "Monday");
  expect(offset).toBe(0);
  expect(dates).toHaveLength(35);
  expect(dates[0]).toBe("2026-12-14");
  expect(dates).toContain("2027-01-10");
  expect(monthGrid("2027-01-01", "2026-12-27", "Sunday").dates).toHaveLength(31);
});
it("keeps calendar descriptions private to each audience and tracks revisions", async () => {
  const e = await post("!event-types", { ...event, description: "Default", location: "Studio 1" });
  const path = "!event-types/" + e.id;
  const text = {
    host: { mode: "custom", template: "Host only · {ATTENDEE_EMAIL} {EVENT_DATE}" },
    guest: { mode: "custom", template: "Hi {ATTENDEE_FIRST_NAME}, meet {HOST} at {LOCATION}." },
  };
  await ok(path + "/calendar-invites", "PATCH", text);
  expect(await ok(path + "/calendar-invites")).toEqual(text);
  expect((await ok(path + "/history"))[0].action).toBe("calendar_invites");
  expect(JSON.stringify(await ok(path))).not.toContain("Host only");
  expect(JSON.stringify(await ok("public/anveio/design-review"))).not.toContain("Host only");
  const b = await post("bookings", booking(e.id));
  expect(b.description).toBe("Hi Alex, meet Anveio at Studio 1.");
  expect(decodeURIComponent((await ok("!bookings/" + b.uid + "/calendar-links")).ics)).toContain(
    "Host only · guest@example.test",
  );
  expect(
    (
      await call(path + "/calendar-invites", "PATCH", {
        guest: { mode: "custom", template: "{MANAGE_LINK}" },
      })
    ).status,
  ).toBe(422);
});
routingCases(fixture);
assignmentCases(fixture);
viewsCases(fixture);
bookingViewsCases(fixture);
connectionsCases(fixture);
it("honors notice and expiry at the hold deadline and detects stale offers", async () => {
  const cutoff = "2027-01-01T00:01:30.000Z";
  const e = await makeInvite({ expiresAt: cutoff });
  expect((await ok("i/" + e.id)).bookBy).toBe(cutoff);
  const hold = { eventTypeId: e.id, slotStart: first };
  expect((await call("slots/reservations", "POST", hold, { "If-Match": "0" })).status).toBe(412);
  const reserved = await post("slots/reservations", hold, { "If-Match": String(e.version) });
  expect(reserved.expiresAt).toBe(cutoff);
  now = Date.parse(cutoff);
  expect((await call("slots/reservations/" + reserved.uid)).status).toBe(404);
  expect(
    (await call("bookings", "POST", { ...booking(e.id), reservationUid: reserved.uid })).status,
  ).toBe(410);
  expect((await ok("!invites/" + e.id, "PATCH", { enabled: false })).enabled).toBe(false);
  const start = "2027-01-01T00:35:00.000Z";
  const withNotice = await makeInvite({ minimumBookingNotice: 30, options: [start] });
  expect((await ok("i/" + withNotice.id)).bookBy).toBe("2027-01-01T00:05:00.000Z");
  const near = await post("slots/reservations", { slotStart: start, eventTypeId: withNotice.id });
  expect(near.expiresAt).toBe("2027-01-01T00:05:00.000Z");
  now = Date.parse(near.expiresAt);
  expect((await call("i/" + withNotice.id)).status).toBe(410);
});
it("releases competing reservations after a limited link is consumed or edited", async () => {
  const e = await post("!event-types", event);
  const path = "!event-types/" + e.id + "/private-links";
  const link = await post(path, {});
  const slots = { slotStart: first, privateLinkId: link.id };
  const old = await post("slots/reservations", slots);
  await ok(path + "/" + link.id, "PATCH", { expiresAt: "2027-01-01T00:01:00Z" });
  expect((await call("slots/reservations/" + old.uid)).status).toBe(404);
  const active = await post("slots/reservations", slots);
  expect(active.expiresAt).toBe("2027-01-01T00:01:00.000Z");
  await post("bookings", { attendee: person, start: next, privateLinkId: link.id });
  expect((await call("slots/reservations/" + active.uid)).status).toBe(404);
  expect((await post("bookings", booking(e.id))).start).toBe(first);
});
windowsCases(fixture);
pickedCases(fixture);
schedulesCases(fixture);
teamsCases(fixture);
sequencesCases(fixture);
gridCases(fixture);
seatsCases(fixture);
discoverCases(fixture);
actionsCases(fixture);
insightsCases(fixture);
offerCases(fixture);
proposalCases(fixture);
optimizedCases(fixture);
policyCases(fixture);
templatesCases(fixture);
fieldsCases(fixture);
defaultsCases(fixture);
rosterCases(fixture);
audienceCases(fixture);
imagesCases(fixture);
describe("public booking documents", () => {
  const read = (path, headers = {}, method = "GET") =>
    calendarDocument(
      new Request(site + "/calendar/" + path, { headers, method }),
      async () =>
        new Response("<html><head></head><body></body></html>", {
          headers: { "content-type": "text/html" },
        }),
      env,
    );
  it("follows its own time request and books a private invitation with a phone and no hidden answers", async () => {
    const e = await makeInvite({
      title: "Quick catch-up",
      location: "Confidential office",
      hideLocation: true,
      systemFields: [
        { field: "email", hidden: true, required: false },
        { field: "attendeePhoneNumber", hidden: false, required: true },
      ],
      bookingFields: [
        { slug: "private", label: "Hidden label", type: "text", hidden: true },
        { slug: "approval", label: "Ready", type: "checkbox", required: true },
      ],
    });
    const path = "i/" + e.id + ".md";
    const response = await read(path + "?email=secret%40example.test");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    const text = await response.text();
    expect(text).not.toMatch(/Confidential office|Hidden label|attendee.email|secret/);
    expect(text).toContain("attendee.phoneNumber");
    const slots = text.match(/GET (http\S+)/)[1];
    const result = await ok(slots.split("/api/v2/")[1]);
    expect(
      Object.values(result)
        .flat()
        .map((x) => x.start),
    ).toEqual([first, next]);
    const body = JSON.parse(text.split("application/json\n\n")[1].split("\n```")[0]);
    body.attendee = { name: "Avery", phoneNumber: "+12025550101", timeZone: "America/New_York" };
    body.start = first;
    expect((await post("bookings", body)).status).toEqual("accepted");
    expect((await read(path)).status).toBe(410);
    expect(await (await read(path)).text()).not.toContain("Avery");
  });
  it("only lists published links, preserves aliases and reports approvals", async () => {
    const e = await post("!event-types", {
      ...event,
      slug: "studio",
      lengthInMinutesOptions: [30, 45],
      confirmationPolicy: { type: "always" },
    });
    const unlisted = await post("!event-types", {
      ...event,
      slug: "unlisted",
      title: "Internal meeting",
      hidden: true,
    });
    const alias = await post("!event-types/" + unlisted.id + "/private-links", {});
    const base = "p/anveio/";
    const index = await (await read(base + "llms.txt")).text();
    expect(index).toContain(base + "studio.md");
    expect(index).toContain(e.id);
    expect(index).not.toMatch(/unlisted|Internal meeting/);
    const hidden = await (await read("i/" + alias.id + ".md")).text();
    expect(hidden).toContain("privateLinkId=" + alias.id);
    expect(hidden).not.toContain(unlisted.id);
    expect(hidden).not.toContain("unlisted");
    const page = await (await read(base + "studio.md")).text();
    expect(page).toContain("host must approve");
    expect(page).toContain("duration=30");
    expect(page).toContain('"lengthInMinutes": 30');
    const absent = await read("p/other/llms.txt");
    expect(absent.status).toBe(404);
    expect(absent.headers.get("content-type")).toContain("text/plain");
    expect((await read(base + "studio.md", { host: "outside.invalid" })).status).toBe(403);
    expect(await (await read(base + "studio.md", {}, "HEAD")).text()).toBe("");
    expect((await read("p/anveio/missing.md")).status).toBe(404);
  });
  it("escapes user content in every HTML context and strips query parameters", async () => {
    const title = "</script><script>alert(7)</script>$&";
    await post("!event-types", {
      ...event,
      slug: "meet",
      title,
      location: 'room"><p onclick="x">',
      bookingFields: [{ slug: "name1", type: "text", label: "</noscript><script>x</script>" }],
    });
    const html = await (await read("p/anveio/meet?name=never-reflect-me")).text();
    expect(html).not.toMatch(/<script>alert|<script>x|<p onclick|never-reflect-me/);
    const json = JSON.parse(html.split('application/ld+json">')[1].split("</script>")[0]);
    expect(json.name).toBe(title);
    expect(json.potentialAction.result.reservationStatus).toBe(
      "https://schema.org/ReservationConfirmed",
    );
    const markdown = await (await read("p/anveio/meet.md")).text();
    expect(markdown).not.toContain("<script>");
  });
});
previewCases(fixture);
recoveryCases(fixture);
it("keeps booking details, busy titles and receipts out of the new invitation screen", async () => {
  const a = await makeInvite({ options: [first], confirmationPolicy: { type: "always" } });
  const b = await post("bookings", { ...booking(a.id), notes: "Internal notes" });
  const existing = await makeInvite({ options: [next], location: "Do not preload" });
  const type = await post("!event-types", { ...event, slug: "type" });
  await post("!busy", {
    title: "Sensitive calendar title",
    start: "2027-02-01T00:00:00Z",
    end: "2027-02-02T01:00:00Z",
  });
  const url = "!workspace?view=composer";
  const summary = await ok(url);
  expect(Object.keys(summary).sort()).toEqual(["pending", "profile"]);
  expect(summary.pending).toBe(1);
  expect(await ok("!workspace?edit=" + existing.id)).toEqual({ ...summary, invite: existing });
  const alias = await post("!event-types/" + type.id + "/private-links", {});
  const linksPath = "!workspace?view=links";
  const editPath = "!workspace?view=linkEditor";
  const links = await ok(linksPath);
  expect((await call(linksPath.slice(1))).status).toBe(401);
  expect((await call(editPath.slice(1))).status).toBe(401);
  expect(links).toMatchObject({ view: "links", pending: 1 });
  expect(links.events).toHaveLength(3);
  expect(links.events.find((e) => e.id === a.id).bookingStatus).toBe("pending");
  const edit = await ok("!workspace?edit=" + type.id);
  expect(edit).toEqual(await ok(editPath + "&edit=" + type.id));
  expect(edit.events).toEqual([type]);
  expect(edit.links.map((l) => l.id)).toEqual([alias.id]);
  const fresh = await ok(editPath);
  expect(fresh.events).toEqual([type]);
  expect(fresh.links).toEqual([]);
  const one = await ok(editPath + "&edit=" + existing.id);
  expect(one.events).toEqual([existing]);
  expect(one.links).toEqual([]);
  const projected = JSON.stringify([links, edit, fresh, one]);
  for (const privateText of [
    "Internal notes",
    "Sensitive calendar title",
    "guest@example",
    "receiptId",
    b.uid,
    b.receiptId,
  ])
    expect(projected).not.toContain(privateText);
  const listText = JSON.stringify(links);
  for (const detail of [
    "Do not preload",
    alias.id,
    "bookingFields",
    "description",
    "inviteRules",
    "bookingUid",
    "schedules",
    "attendee",
  ])
    expect(listText).not.toContain(detail);
  for (const set of [
    "view=links&edit=" + a.id,
    "view=linkEditor&uid=" + b.uid,
    "view=linkEditor&edit=" + a.id + "&edit=" + type.id,
    "view=links&template=" + type.id,
  ]) {
    expect((await call("!workspace?" + set)).status).toBe(422);
  }
  expect((await call(url.slice(1))).status).toBe(401);
  expect((await call("workspace/search")).status).toBe(401);
  const find = "!workspace/search",
    term = { search: "Guest@Example" };
  expect((await call(find)).status).toBe(404);
  expect((await call(find.slice(1), "POST", term)).status).toBe(401);
  expect((await call(find + "?search=Alex", "POST", term)).status).toBe(422);
  for (const search of ["", "  ", "a".repeat(201), "a\nname"]) {
    expect((await call(find, "POST", { search })).status).toBe(422);
  }
  const index = await post(find, term);
  expect(index.bookings).toEqual([
    { uid: b.uid, name: "Alex", title: "Design review", start: b.start, status: b.status },
  ]);
  expect(index.links).toEqual([]);
  const byTitle = await post(find, { search: "  design review " });
  expect(byTitle.links.some((e) => e.id === existing.id)).toBe(true);
  expect(byTitle.links.some((e) => e.id === a.id)).toBe(false);
  expect(JSON.stringify([summary, index])).not.toMatch(
    /Internal notes|guest@example|Do not preload|Sensitive calendar|receiptId/,
  );
  // Grow the same isolated workspace without writing a thousand HTTP transactions.
  await env.store.run(true, (s) => {
    for (let i = 0; i < 1000; i++)
      s.bookings.push({
        ...s.bookings[0],
        uid: crypto.randomUUID(),
        receiptId: crypto.randomUUID(),
        status: "accepted",
      });
  });
  const many = await post(find, { search: "alex" });
  expect(many.bookings).toHaveLength(8);
  expect(many.totalBookings).toEqual(1001);
  expect(JSON.stringify(many).length).toBeLessThan(2000);
  expect(await ok(url)).toEqual(summary);
  const full = await (await call("!workspace")).text();
  const compact = await (await call(url)).text();
  expect(compact.length).toBeLessThan(500);
  expect(full.length).toBeGreaterThan(1000000);
  const linksText = await (await call(linksPath)).text();
  expect(JSON.parse(linksText).data).toEqual(links);
  expect(linksText.length).toBeLessThan(3000);
  const editText = await (await call(editPath + "&edit=" + type.id)).text();
  expect(JSON.parse(editText).data).toEqual(edit);
  expect(editText.length).toBeLessThan(5000);
  const homePath = "!workspace?view=home";
  const bookingPath = "!workspace?view=appointment&uid=" + b.uid;
  const homeText = await (await call(homePath)).text();
  const appointmentText = await (await call(bookingPath)).text();
  const home = JSON.parse(homeText).data;
  expect(home).toMatchObject({
    view: "home",
    today: 0,
    upcoming: 1001,
    pending: 1,
    requests: 1,
    links: 1,
  });
  expect(home.next).toHaveLength(6);
  expect(home.next[0]).toMatchObject({
    title: "Design review",
    name: "Alex",
    guestTimeZone: person.timeZone,
    start: first,
  });
  expect(homeText).not.toMatch(
    /Internal notes|guest@example|Do not preload|Sensitive calendar|receiptId/,
  );
  expect(homeText.length).toBeLessThan(2000);
  const appointment = JSON.parse(appointmentText).data;
  expect(appointment.booking).toMatchObject({
    uid: b.uid,
    receiptId: b.receiptId,
    notes: "Internal notes",
  });
  expect(appointment.events).toHaveLength(1);
  expect(appointment.events[0].id).toBe(a.id);
  expect(appointment.bookings).toEqual([]);
  expect(appointmentText).not.toMatch(/Do not preload|Sensitive calendar/);
  expect(appointmentText.split("receiptId")).toHaveLength(2);
  expect(appointmentText.length).toBeLessThan(8000);
  expect((await call(bookingPath.slice(1))).status).toBe(401);
  expect((await call(homePath.slice(1))).status).toBe(401);
  expect((await call("!workspace?view=appointment&uid=" + b.receiptId)).status).toBe(404);
  for (const path of [
    "view=appointment",
    "uid=" + b.uid,
    "view=home&edit=" + a.id,
    "view=appointment&uid=" + b.uid + "&uid=" + b.uid,
    "view=no-such-view",
    "view=home&view=summary",
  ])
    expect((await call("!workspace?" + path)).status, path).toBe(422);
  if (process.env.CALENDAR_BENCHMARK)
    console.log(
      "Workspace response bytes",
      Buffer.byteLength(full),
      "composer",
      Buffer.byteLength(compact),
      "home",
      Buffer.byteLength(homeText),
      "appointment",
      Buffer.byteLength(appointmentText),
      "links",
      Buffer.byteLength(linksText),
      "editor",
      Buffer.byteLength(editText),
    );
});
providerCases({
  attach: (read, clock) => {
    const raw = env.store;
    env.store = checkedStore(raw, read, clock);
    return () => raw.run(false, (s) => s);
  },
  ...fixture,
});
sessionCases({
  current: () => env,
  ...fixture,
});
statusCases(fixture);
lostCases(fixture);
scenariosCases(fixture);
agendaCases(fixture);
icalCases(fixture);
reuseCases(fixture);
findCases(fixture);
preferencesCases(fixture);
setupCases(fixture);
copiesCases({ ...fixture, current: () => env });
if (process.env.CALENDAR_SCALE)
  it(
    "profiles the personal scheduling workload",
    async () => measureCalendar("sqlite", env, fixture),
    120000,
  );
snapshotsCases({ ...fixture, current: () => env });
limitsCases(fixture);
navigationCases(fixture);
activityCases(fixture);
alternativesCases(fixture);
appearanceCases(fixture);
contractCases(fixture);
draftCases(fixture);
holdCases(fixture);
placesCases(fixture);
networkCases(fixture);
descriptionCases(fixture);
replacementCases(fixture);
updatesCases(fixture);
personalQueryCases(fixture);
moveLengthCases(fixture);
weekStartCases(fixture);
ownerClockCases(fixture);
hostReviewCases(fixture);
weeklyCases(fixture);
labelsCases(fixture);
repeatsCases(fixture);
recurrenceCases(fixture);
travelCases(fixture);
absencesCases(fixture);
comparisonCases(fixture);
horizonCases(fixture);
lifecycleCases(fixture);
const initdb = process.env.CALENDAR_TEST_INITDB;
it.runIf(initdb)(
  "serializes conflicting transactions across independent Postgres pools",
  async ({ onTestFinished }) => {
    const bin = dirname(initdb);
    const dir = mkdtempSync("/tmp/ancal-");
    const data = join(dir, "db");
    const control = (...args) => execFileSync(join(bin, "pg_ctl"), ["-D", data, ...args]);
    let started = false,
      disposed = false;
    function shutdown() {
      if (disposed) return;
      if (started) control("-m", "fast", "-w", "stop");
      rmSync(dir, { recursive: true, force: true });
      disposed = true;
    }
    // A test deadline can interrupt the async body before its finally block.
    onTestFinished(shutdown);
    const stores = [];
    try {
      execFileSync(initdb, [
        "-D",
        data,
        "-U",
        "postgres",
        "-A",
        "trust",
        "--no-sync",
        "-E",
        "UTF8",
        "--locale=C",
      ]);
      control(
        "-o",
        "-k " + dir + " -c listen_addresses= -F",
        "-l",
        join(dir, "log"),
        "-w",
        "start",
      );
      started = true;
      for (let i = 0; i < 2; i++)
        stores.push(
          await postgresStore(
            postgres({ host: dir, database: "postgres", username: "postgres", onnotice: () => {} }),
          ),
        );
      const a = { ...env, store: stores[0] },
        b = { ...env, store: stores[1] };
      await mediaPostgres({ a, b, ok, call, first });
      await draftPostgres({ a, b, ok, call, request });
      await alternativesPostgres({ a, b, ok, call, request });
      await holdPostgres({ a, b, request, first, ok, call });
      const sameInvite = { "idempotency-key": crypto.randomUUID() };
      const saved = await Promise.all(
        [a, b].map((db) =>
          ok("!invites", "POST", { ...request, holdOptions: false }, sameInvite, db),
        ),
      );
      expect(saved[0].id).toBe(saved[1].id);
      const sameChange = {
        "idempotency-key": crypto.randomUUID(),
        "if-match": String(saved[0].version),
      };
      const address = "!invites/" + saved[0].id;
      const updates = await Promise.all(
        [b, a].map((db) => ok(address, "PATCH", { title: "Edit once" }, sameChange, db)),
      );
      expect(updates[0].version).toBe(saved[0].version + 1);
      expect(updates[1]).toEqual(updates[0]);
      await ok(address, "DELETE", undefined, {}, a);
      const e = await ok("!invites", "POST", request, {}, a);
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          call("bookings", "POST", booking(e.id, i % 2 ? first : next), {}, i % 2 ? a : b),
        ),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 410)).toHaveLength(9);
      expect(await ok("!bookings", "GET", undefined, {}, b)).toHaveLength(1);
      // Concurrent acknowledgements may clear only the observed version.
      // Both serializations must leave the guest's later move unread.
      const created = (await results.find((r) => r.status === 201).json()).data;
      const activity = "!me/activity";
      const one = await ok(activity, "GET", undefined, {}, a);
      expect(one.items).toHaveLength(1);
      const old = one.items[0];
      expect(old.id).toBe(created.uid);
      const nextStart = created.start === first ? next : first;
      const seen = { seen: [{ id: old.id, version: old.version }] };
      await Promise.all([
        ok(activity, "PATCH", seen, {}, a),
        ok(
          "guest/reschedule",
          "POST",
          { start: nextStart },
          { "x-anveio-booking": created.receiptId },
          b,
        ),
      ]);
      for (const db of [a, b]) {
        const changes = await ok(activity + "?view=unread", "GET", undefined, {}, db);
        expect(changes.items).toHaveLength(1);
        expect(changes.items[0]).toMatchObject({
          id: created.uid,
          start: nextStart,
          previousStart: created.start,
          action: "reschedule",
          version: old.version + 1,
        });
      }
      expect(await ok(activity, "PATCH", seen, {}, b)).toMatchObject({ unread: 1, skipped: 1 });
      const reserveSame = await Promise.all(
        [a, b].map((db) =>
          call("!invites", "POST", { ...request, options: ["2027-01-07T19:00:00Z"] }, {}, db),
        ),
      );
      expect(reserveSame.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      const slotStart = "2027-01-08T16:00:00.000Z";
      const links = await Promise.all(
        [a, b].map((db) =>
          ok("!invites", "POST", { ...request, holdOptions: false, options: [slotStart] }, {}, db),
        ),
      );
      const claims = await Promise.all(
        links.map((link, i) =>
          call("slots/reservations", "POST", { slotStart, eventTypeId: link.id }, {}, i ? b : a),
        ),
      );
      expect(claims.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 409]);
      const winner = claims.findIndex((r) => r.ok);
      const hold = (await claims[winner].json()).data;
      expect(
        (await call("bookings", "POST", booking(links[1 - winner].id, slotStart), {}, a)).status,
      ).toBe(409);
      const exact = { ...booking(links[winner].id, slotStart), reservationUid: hold.uid };
      const idem = { "idempotency-key": "independent-pool-retry" };
      const accepted = await Promise.all(
        [a, b].map((db) => ok("bookings", "POST", exact, idem, db)),
      );
      expect(accepted[0].receiptId).toBe(accepted[1].receiptId);
      expect(
        (await call("bookings", "POST", booking(links[1 - winner].id, slotStart), {}, b)).status,
      ).toBe(409);
      expect(await ok("!bookings", "GET", undefined, {}, a)).toHaveLength(2);
      const dates = ["2027-01-21T14:00:00.000Z", "2027-01-21T18:00:00.000Z"];
      await providerPostgres({
        a,
        b,
        ok,
        call,
        request: { ...request, options: dates },
        first: dates[0],
        next: dates[1],
        booking,
      });
      await copiesPostgres({ a, b, ok, call });
      const direct = postgres({
        host: dir,
        database: "postgres",
        username: "postgres",
        onnotice: () => {},
      });
      try {
        await snapshotsPostgres(a, b, direct, fixture);
      } finally {
        await direct.end({ timeout: 5 });
      }
      if (process.env.CALENDAR_SCALE) await measureCalendar("postgres", a, fixture);
    } finally {
      try {
        for (const store of stores) await store.close();
      } finally {
        shutdown();
      }
    }
  },
  // Include initdb, server startup and shutdown on busy local machines.
  120_000,
);
