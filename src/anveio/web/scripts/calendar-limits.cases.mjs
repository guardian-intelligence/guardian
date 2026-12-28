import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { sqliteStore } from "../src/calendar/store.server";
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Compare the slot API, editor and real claims with independent direct
// counting around month, year, date-line, DST and ISO week boundaries.
export default function limitsCases({ ok, call, booking }) {
  const source = process.env.CALENDAR_LIMIT_CASES;
  if (!source) return;
  it("matches independent period counts across owner and event time zones", async () => {
    const cases = readFileSync(source, "utf8")
      .trim()
      .split("\n")
      .map((row) => JSON.parse(row));
    expect(cases).toHaveLength(1690);
    const pairs = new Set(
      cases.filter((c) => c.index >= 16).map((c) => c.ownerWeek + "/" + c.linkWeek),
    );
    expect(pairs.size).toBe(49);
    let allowed = 0,
      accepted = 0,
      rejected = 0,
      manual = 0;
    for (const c of cases) {
      const zero = Date.parse(c.day + "T00:00:00Z");
      const at = (t) => new Date(zero + t * 60000).toISOString();
      const env = {
        origin: "http://127.0.0.1:4268",
        local: true,
        now: () => zero - 10 * 86400000,
        store: sqliteStore(":memory:"),
      };
      const send = (path, body, method = body ? "POST" : "GET") => ok(path, method, body, {}, env);
      const label = [c.day, c.owner, c.link, c.index].join(" ");
      try {
        const schedule = await send("!schedules", {
          name: "Whole day",
          timeZone: "UTC",
          isDefault: true,
          availability: [{ days, startTime: "00:00", endTime: "24:00" }],
        });
        const options = {
          scheduleId: schedule.id,
          slotInterval: 60,
          lengthInMinutes: c.length,
          timeZone: c.link,
          weekStart: c.linkWeek,
        };
        const e = await send("!event-types", { ...options, title: "Review" });
        const other = await send("!event-types", { ...options, title: "Check in" });
        await send("bookings", booking(e.id, at(0)));
        // Seed the history inside this disposable DB, including previously
        // rejected records and different durations. Subsequent reads, edits
        // and claims all cross the same API as the booking page.
        await env.store.run(true, (s) => {
          const template = s.bookings[0];
          s.bookings = c.past.map(([minute, lengthInMinutes, status, same]) => ({
            ...template,
            eventTypeId: same ? e.id : other.id,
            uid: crypto.randomUUID(),
            receiptId: crypto.randomUUID(),
            start: at(minute),
            end: at(minute + lengthInMinutes),
            lengthInMinutes,
            status,
          }));
        });
        await send(
          "!me",
          { timeZone: c.owner, weekStart: c.ownerWeek, bookingLimitsCount: c.ownerLimits },
          "PATCH",
        );
        await send(
          "!event-types/" + e.id,
          { bookingLimitsCount: c.counts, bookingLimitsDuration: c.minutes },
          "PATCH",
        );
        const q = new URLSearchParams({ lengthInMinutes: c.length, timeZone: c.link });
        for (const [minute] of c.manual) q.append("start", at(minute));
        const checks = await send("!invites/availability?" + q);
        expect(
          checks.map((x) => [(Date.parse(x.start) - zero) / 60000, x.available]),
          label + " manual",
        ).toEqual(c.manual);
        manual += checks.length;
        const read = await send(
          "slots?" +
            new URLSearchParams({
              eventTypeId: e.id,
              format: "range",
              start: at(-4 * 1440),
              end: at(5 * 1440),
              timeZone: "UTC",
            }),
        );
        const actual = Object.values(read)
          .flat()
          .map((x) => (Date.parse(x.start) - zero) / 60000)
          .sort((a, b) => a - b);
        expect(actual, label + " recurring").toEqual(c.starts);
        allowed += actual.length;
        const blocked = c.manual.find(([n]) => !c.starts.includes(n));
        if (blocked) {
          const attempt = await call("bookings", "POST", booking(e.id, at(blocked[0])), {}, env);
          expect(attempt.status, label + " unavailable time").toBe(409);
          rejected++;
        }
        if (actual.length) {
          const selected = at(actual[c.index % actual.length]);
          expect(
            (await send("bookings", booking(e.id, selected))).start,
            label + " open time",
          ).toBe(selected);
          accepted++;
        }
      } catch (error) {
        console.error("Period count case", label);
        throw error;
      } finally {
        await env.store.close();
      }
    }
    console.log("Independent period counts", {
      cases: cases.length,
      manual,
      allowed,
      accepted,
      rejected,
    });
  }, 120000);
}
