import { describe, it, expect, vi } from "vitest";
import { googleFreeBusy } from "../src/calendar/freeBusy.server";
import { checkedStore } from "../src/calendar/checkedStore.server";

const range = { start: "2027-01-01T00:00:00.000Z", end: "2027-02-01T00:00:00.000Z" };
const busy = (start, end) => ({ start, end });
const moment = (t) => "2027-01-04T" + t + ":00.000Z";
const envelope = {
  kind: "calendar#freeBusy",
  timeMin: range.start,
  timeMax: range.end,
  calendars: { work: { busy: [] } },
};
const failed = { status: 503, code: "calendar_unavailable" };
const sample = busy(moment("16:00"), moment("16:30"));

export default function providerCases({
  call,
  ok,
  post,
  booking,
  first,
  next,
  request,
  makeInvite,
  event,
  attach,
}) {
  describe("read-only provider adapter, simulated replies only", () => {
    it("requests only UTC bounds and approved IDs, merges overlaps and omits extra fields", async () => {
      const accounts = ["work", "second@example.test", "work"];
      const input = vi.fn(async () => "fixture-only\n");
      const send = vi.fn(async () =>
        Response.json({
          ...envelope,
          calendars: {
            work: {
              busy: [
                { ...busy(moment("16:10"), moment("16:40")), title: "Confidential" },
                busy("2026-12-31T23:58:00Z", "2027-01-01T00:05:00Z"),
                busy("2027-01-31T23:58:00Z", "2027-02-08T00:00:00Z"),
                busy("2027-02-01T00:00:00Z", "2027-02-04T00:00:00Z"),
              ],
            },
            "second@example.test": { busy: [busy("2027-01-04T08:00:00-08:00", moment("16:20"))] },
          },
        }),
      );
      const lookup = googleFreeBusy(accounts, input, send);
      const rows = await lookup(range);
      expect(rows).toEqual([
        busy(range.start, "2027-01-01T00:05:00.000Z"),
        busy(moment("16:00"), moment("16:40")),
        busy("2027-01-31T23:58:00.000Z", range.end),
      ]);
      const [url, options] = send.mock.calls[0];
      expect(url).toBe("https://www.googleapis.com/calendar/v3/freeBusy");
      expect(options).toMatchObject({
        method: "POST",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: { authorization: "Bearer fixture-only" },
      });
      expect(JSON.parse(options.body)).toEqual({
        timeMin: range.start,
        timeMax: range.end,
        timeZone: "UTC",
        items: [{ id: "work" }, { id: "second@example.test" }],
      });
      await lookup(range);
      expect(input).toHaveBeenCalledTimes(2);
    });
    it("fails closed for all partial calendars and missing, malformed, truncated or oversized responses", async () => {
      const responses = [
        () => Response.json({ ...envelope, calendars: { other: { busy: [] } } }),
        () =>
          Response.json({
            ...envelope,
            calendars: { work: { errors: [{ reason: "internalError" }], busy: [] } },
          }),
        () => Response.json({ ...envelope, calendars: { work: {} } }),
        () =>
          Response.json({
            ...envelope,
            calendars: { work: { busy: [{ start: range.end, end: range.start }] } },
          }),
        () =>
          Response.json({
            ...envelope,
            calendars: { work: { busy: [{ start: "bad", end: range.end }] } },
          }),
        () => Response.json({ ...envelope, timeMax: "2027-01-10T11:00:00Z" }),
        () => Response.json({ ...envelope, groups: { other: {} } }),
        () => Response.json({ ...envelope, kind: "unrecognized" }),
        () => Response.json({ ...envelope, extra: ".".repeat(2 * 1024 * 1024) }),
        () => new Response("malformed"),
        () => new Response("", { status: 429 }),
        () => new Response("", { status: 401 }),
        () => new Response("", { status: 302 }),
        () => {
          throw new Error("Hidden provider detail");
        },
      ];
      for (const response of responses) {
        const lookup = googleFreeBusy(["work"], async () => "example", response);
        await expect(lookup(range)).rejects.toMatchObject(failed);
      }
      const send = vi.fn();
      for (const bad of ["", "bad\nheader"]) {
        await expect(googleFreeBusy(["work"], async () => bad, send)(range)).rejects.toMatchObject(
          failed,
        );
      }
      expect(send).not.toHaveBeenCalled();
      for (const ids of [
        [],
        ["not an id"],
        ["__proto__"],
        Array.from({ length: 51 }, (_, i) => String(i)),
      ])
        expect(() => googleFreeBusy(ids, async () => "example", send)).toThrow("couldn’t check");
    });
  });
  describe("personal scheduling with an injected free/busy reader", () => {
    it("uses the provider only for relevant times, honors buffer edges and never stores its results", async () => {
      const read = vi.fn(async () => [sample]);
      const stored = attach(read);
      const brief = await ok("!calendars");
      expect(brief.externalConflictCheck).toBe("google");
      await ok("!workspace?view=composer");
      expect((await call("invites/availability?start=" + first)).status).toBe(401);
      expect((await call("i/" + crypto.randomUUID())).status).toBe(404);
      expect(read).not.toHaveBeenCalled();
      const list = await ok(
        "!invites/availability?lengthInMinutes=30&start=" + first + "&start=" + next,
      );
      expect(list).toMatchObject([
        { available: false, restrictions: ["CALENDAR"] },
        { available: true },
      ]);
      const choices = await ok(
        "!invites/suggestions?from=2027-01-04&days=1&lengthInMinutes=30&timeZone=UTC&afterEventBuffer=1",
      );
      expect(choices.starts).not.toContain(first);
      expect(choices.starts).not.toContain(moment("15:30"));
      expect(choices.starts).toContain(moment("16:30"));
      expect(read.mock.calls[0][0].start).not.toEqual(first);
      expect(read.mock.calls[0][0].end).not.toEqual(next);
      expect((await call("!invites", "POST", request)).status).toBe(409);
      expect(
        (
          await call("!invites", "POST", {
            ...request,
            options: [moment("15:30")],
            afterEventBuffer: 1,
          })
        ).status,
      ).toBe(409);
      const invite = await makeInvite({ options: [moment("15:30"), moment("16:30")] });
      const listing = await ok("i/" + invite.id);
      expect(listing.options).toHaveLength(2);
      expect(JSON.stringify(listing)).not.toContain("google");
      const path = "!calendars/busy-times?dateFrom=2027-01-04&dateTo=2027-01-04";
      expect(await ok(path + "&calendar=google")).toEqual([{ ...sample, source: "google" }]);
      const agenda = await ok(path.replace("busy-times", "agenda"));
      expect(agenda.blocks.filter((v) => v.kind === "google")).toMatchObject([
        { ...sample, title: "Google Calendar" },
      ]);
      expect((await ok(path + "&calendar=anveio")).every((x) => x.source !== "google")).toBe(true);
      const state = await stored();
      expect(state.calendarSources).toHaveLength(0);
      expect(state.calendarEntries).toHaveLength(0);
      expect(JSON.stringify(state)).not.toContain("google");
      expect(state.events).toHaveLength(1);
      expect(state.linkChanges).toHaveLength(1);
    });
    it("bypasses the read cache on claims and rejects a newly busy option despite a form hold", async () => {
      const invite = await makeInvite();
      let rows = [];
      const read = vi.fn(async () => rows);
      attach(read);
      const lookup = () => ok("i/" + invite.id);
      expect((await lookup()).options).toHaveLength(2);
      const reads = read.mock.calls.length;
      await lookup();
      expect(read).toHaveBeenCalledTimes(reads);
      const hold = await post("slots/reservations", { eventTypeId: invite.id, slotStart: first });
      expect(read.mock.calls.length).toBeGreaterThan(reads);
      rows = [sample];
      const claim = { ...booking(invite.id), reservationUid: hold.uid };
      expect((await call("bookings", "POST", claim)).status).toBe(409);
      expect(await ok("!bookings")).toHaveLength(0);
      expect((await lookup()).options.map((t) => t.start)).toEqual([next]);
      expect((await post("bookings", booking(invite.id, next))).start).toBe(next);
    });
    it("blocks unavailable checks, preserves unrelated writes and allows a cancellation during an outage", async () => {
      const invite = await makeInvite();
      const other = await makeInvite({ options: [moment("12:00")] });
      const accepted = await post("bookings", booking(other.id, moment("12:00")));
      const read = vi.fn(async () => {
        throw Error("secret provider detail");
      });
      attach(read);
      const bad = await call("i/" + invite.id);
      expect(bad.status).toBe(503);
      const message = await bad.text();
      expect(message).not.toContain("secret provider detail");
      expect(message).toContain("calendar_unavailable");
      expect((await call("bookings", "POST", booking(invite.id))).status).toBe(503);
      expect((await ok("!invites/" + invite.id)).consumed).toBe(false);
      const times = read.mock.calls.length;
      await ok("!me", "PATCH", { name: "New name" });
      await post("!bookings/" + accepted.uid + "/cancel", {});
      expect(read).toHaveBeenCalledTimes(times);
    });
    it("refreshes after a read expires and refuses a reply that arrived too late to commit", async () => {
      const e = await makeInvite({ options: [first] });
      let clock = 0;
      let delay = false;
      const read = vi.fn(async () => {
        if (delay) clock += 16000;
        return [];
      });
      attach(read, () => clock);
      await ok("i/" + e.id);
      await ok("i/" + e.id);
      expect(read).toHaveBeenCalledTimes(1);
      clock += 15000;
      await ok("i/" + e.id);
      expect(read).toHaveBeenCalledTimes(2);
      delay = true;
      expect((await call("bookings", "POST", booking(e.id))).status).toBe(503);
      expect(await ok("!bookings")).toHaveLength(0);
    });
    it("checks the connection privately and selects busy intervals across UTC window boundaries", async () => {
      const path = "!calendars/google/check";
      expect((await ok(path)).connected).toBe(false);
      const date = Date.parse(first);
      const step = 28 * 86400000;
      const edge = (Math.floor(date / step) + 1) * step;
      const at = (ms) => new Date(ms).toISOString();
      const read = vi.fn(async ({ start, end }) => [
        busy(
          at(Math.max(Date.parse(start), edge - 60000)),
          at(Math.min(Date.parse(end), edge + 60000)),
        ),
      ]);
      attach(read);
      expect((await call(path.slice(1))).status).toBe(401);
      expect(read).not.toHaveBeenCalled();
      expect(await ok(path)).toEqual({ connected: true, readOnly: true, remote: true });
      const rows = await ok(
        "!calendars/busy-times?calendar=google&dateFrom=" +
          at(edge - 3600000) +
          "&dateTo=" +
          at(edge + 3600000),
      );
      expect(rows).toEqual([{ source: "google", start: at(edge - 60000), end: at(edge + 60000) }]);
      expect(
        (await call("!invites", "POST", { ...request, options: [at(edge - 60000)] })).status,
      ).toBe(409);
    });
    it("updates optimized starts from free intervals and checks pending final approvals again", async () => {
      const e = await post("!event-types", {
        ...event,
        lengthInMinutes: 60,
        showOptimizedSlots: true,
        confirmationPolicy: { type: "always" },
      });
      let spans = [busy(moment("10:00"), moment("10:15"))];
      attach(async () => spans);
      const options = async () =>
        Object.values(await ok("slots?start=2027-01-04&end=2027-01-04&eventTypeId=" + e.id))
          .flat()
          .map((t) => t.start);
      // A long day ending at 17:00 has enough slack to keep whole hours.
      expect(await options()).toEqual(
        ["09:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"].map(moment),
      );
      // The published interruption example has a shorter 09:00–11:30 window.
      await ok("!schedules/default", "PATCH", {
        overrides: [{ date: "2027-01-04", startTime: "09:00", endTime: "11:30" }],
      });
      expect(await options()).toEqual([moment("09:00"), moment("10:15")]);
      const b = await post("bookings", booking(e.id, moment("10:15")));
      expect(b.status).toBe("pending");
      spans = [busy(moment("10:00"), moment("10:16"))];
      const path = "!bookings/" + b.uid + "/confirm";
      expect((await call(path, "POST", {})).status).toBe(409);
      expect((await ok("!bookings/" + b.uid)).status).toBe("pending");
      spans = [];
      expect((await post(path, {})).status).toBe("accepted");
    });
    it("rechecks a fresh local snapshot when a competing writer books during the provider read", async () => {
      const e = await makeInvite();
      let arrive, release;
      const started = new Promise((resolve) => (arrive = resolve));
      const gate = new Promise((resolve) => (release = resolve));
      let delay = true;
      attach(async () => {
        if (delay) {
          delay = false;
          arrive();
          await gate;
        }
        return [];
      });
      const delayed = call("bookings", "POST", booking(e.id, first));
      await started;
      const winner = await post("bookings", booking(e.id, next));
      release();
      expect(winner.start).toBe(next);
      expect((await delayed).status).toBe(410);
      expect(await ok("!bookings")).toHaveLength(1);
    });
  });
}

export async function providerPostgres({ a, b, ok, call, first, next, request, booking }) {
  const e = await ok("!invites", "POST", request, {}, a);
  let arrive, release;
  const started = new Promise((resolve) => (arrive = resolve));
  const gate = new Promise((resolve) => (release = resolve));
  const slow = {
    ...a,
    store: checkedStore(a.store, async () => {
      arrive();
      await gate;
      return [];
    }),
  };
  const fast = { ...b, store: checkedStore(b.store, async () => []) };
  const pending = call("bookings", "POST", booking(e.id, first), {}, slow);
  await Promise.race([
    started,
    pending.then((r) => {
      throw Error("Unexpected status " + r.status);
    }),
  ]);
  try {
    const winner = await ok("bookings", "POST", booking(e.id, next), {}, fast);
    expect(winner.start).toBe(next);
  } finally {
    release();
  }
  expect((await pending).status).toBe(410);
  const rows = await ok("!bookings?eventTypeId=" + e.id, "GET", undefined, {}, a);
  expect(rows).toHaveLength(1);
  await ok("!bookings/" + rows[0].uid + "/cancel", "POST", {}, {}, b);
}
