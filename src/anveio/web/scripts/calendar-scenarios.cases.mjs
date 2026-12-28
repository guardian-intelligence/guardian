import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sqliteStore } from "../src/calendar/store.server";
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const hour = (m) => [Math.floor(m / 60), m % 60].map((x) => String(x).padStart(2, "0")).join(":");
const hours = ([a, b]) => ({ startTime: hour(a), endTime: hour(b) });

// Generate fixtures independently with calendar-scenarios.py. Exercise the
// real HTTP handlers, validation, serialization and storage on every case.
export default function scenariosCases({ ok, booking }) {
  const source = process.env.CALENDAR_SCENARIOS;
  if (!source) return;
  it("matches minute-by-minute scheduling decisions in synthetic scenarios", async () => {
    const rows = readFileSync(source, "utf8")
      .trim()
      .split("\n")
      .map((r) => JSON.parse(r));
    expect(rows).toHaveLength(624);
    const seen = new Set();
    let probes = 0,
      slots = 0,
      bookings = 0;
    let matched = 0,
      recommended = 0;
    for (const c of rows) {
      const label = [c.name, c.day, c.index].join(" ");
      if (seen.has(label)) throw Error("Repeated scenario " + label);
      seen.add(label);
      const zero = Date.parse(c.day + "T00:00:00Z");
      const stamp = (m) => new Date(zero + m * 60000).toISOString();
      const env = {
        store: sqliteStore(":memory:"),
        now: () => zero + c.now * 60000,
        origin: "http://127.0.0.1:4268",
        local: true,
      };
      const send = (path, body) => ok(path, body ? "POST" : "GET", body, {}, env);
      try {
        const schedule = await send("!schedules", {
          name: "Desk hours",
          timeZone: c.name,
          isDefault: true,
          availability: c.ordinary.map((pair) => ({ ...hours(pair), days })),
          overrides: c.override.map((pair) => ({ ...hours(pair), date: c.day })),
        });
        const [t, size, before, after] = c.other;
        await send("!invites", {
          title: "Private interval",
          options: [stamp(t)],
          lengthInMinutes: size,
          beforeEventBuffer: before,
          afterEventBuffer: after,
        });
        for (const [a, b] of c.busy) await send("!busy", { start: stamp(a), end: stamp(b) });
        const config = {
          lengthInMinutes: c.length,
          timeZone: c.link,
          minimumBookingNotice: c.notice,
          beforeEventBuffer: c.before,
          afterEventBuffer: c.after,
        };
        const q = new URLSearchParams(config);
        for (const [m] of c.checks) q.append("start", stamp(m));
        const choices = await send("!invites/availability?" + q);
        expect(
          choices.map((v) => [(Date.parse(v.start) - zero) / 60000, v.available, v.withinHours]),
          label + " one-off",
        ).toEqual(c.checks);
        probes += choices.length;
        const [guestTimeZone, a, b, guestWeekdays, interval, selected] = c.guest;
        const search = new URLSearchParams({
          ...config,
          from: c.day,
          days: 1,
          interval,
          guestTimeZone,
          guestStart: hour(a),
          guestEnd: hour(b),
          guestWeekdays,
        });
        for (const offset of selected) search.append("selected", stamp(offset));
        const result = await send("!invites/suggestions?" + search);
        expect(result.starts, label + " guest hours").toEqual(c.matches.map(stamp));
        expect(result.recommended, label + " suggested count").toHaveLength(c.count);
        result.recommended.forEach((start, i) => {
          if (!result.starts.includes(start)) throw Error("Unknown suggested time");
          if (i && Date.parse(start) - Date.parse(result.recommended[i - 1]) < c.length * 60000)
            throw Error("Overlapping suggestions");
        });
        matched += result.starts.length;
        recommended += result.recommended.length;
        const e = await send("!event-types", {
          ...config,
          title: "Check",
          scheduleId: schedule.id,
          slotInterval: c.step,
          offsetStart: c.offset,
          onlyShowFirstAvailableSlot: c.first,
        });
        const root =
          "slots?" +
          new URLSearchParams({ eventTypeId: e.id, start: c.day, end: c.day, timeZone: c.visitor });
        const read = async () => {
          const result = await send(root + "&format=range");
          return Object.values(result)
            .flat()
            .map((v) => {
              if (Date.parse(v.end) - Date.parse(v.start) !== c.length * 60000)
                throw Error("Wrong length");
              return (Date.parse(v.start) - zero) / 60000;
            })
            .sort((a, b) => a - b);
        };
        const starts = await read();
        expect(starts, label + " starts").toEqual(c.picks);
        slots += starts.length;
        expect(await send(root + "&format=days"), label + " dates").toEqual(c.groups);
        if (starts.length) {
          const slotStart = stamp(starts[0]);
          const reservation = await send("slots/reservations", { eventTypeId: e.id, slotStart });
          expect(await read(), label + " after hold").toEqual(c.afterBooking);
          const b = await send("bookings", {
            ...booking(e.id, slotStart),
            reservationUid: reservation.uid,
          });
          expect(b.start).toBe(slotStart);
          expect(await read(), label + " after booking").toEqual(c.afterBooking);
          bookings++;
        }
      } catch (error) {
        console.error("Scenario", label);
        throw error;
      } finally {
        await env.store.close();
      }
    }
    console.log("Independent scheduling comparison", {
      scenarios: seen.size,
      probes,
      slots,
      bookings,
      matched,
      recommended,
    });
  }, 120000);
}
