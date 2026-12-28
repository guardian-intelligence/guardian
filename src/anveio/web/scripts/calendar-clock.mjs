// Pipe in the JSON lines emitted by calendar-zones.py. Run outside Vitest so
// routine checks do not depend on a second runtime or the host tzdata version.
import { createInterface } from "node:readline";
import { hm, instants, MINUTE, wall } from "../src/calendar/time.ts";

const dates = new Set();
const zones = new Set();
let ordinary = 0,
  gaps = 0,
  folds = 0,
  checked = 0;
let failures = 0;
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const [zone, date, segments] = JSON.parse(line);
  const key = zone + " " + date;
  if (dates.has(key)) throw new Error("Repeated date " + key);
  dates.add(key);
  zones.add(zone);
  const base = Date.parse(date + "T00:00:00Z");
  let reported = false;
  for (const [i, [start, offsets]] of segments.entries()) {
    const end = segments[i + 1]?.[0] ?? 1440;
    for (let m = start; m < end; m++) {
      const time = hm(m);
      const expected = offsets.map((offset) => base + (m - offset) * MINUTE);
      const actual = instants(date, time, zone);
      if (expected.length === 0) gaps++;
      else if (expected.length === 1) ordinary++;
      else folds++;
      checked++;
      if (
        expected.length !== actual.length ||
        expected.some((instant, j) => {
          const local = wall(instant, zone);
          return instant !== actual[j] || local.date !== date || local.time !== time;
        })
      ) {
        failures++;
        if (!reported) console.error({ zone, date, time, expected, actual });
        reported = true;
      }
    }
  }
}
if (zones.size !== 32 || !folds || !gaps || checked !== dates.size * 1440 || checked < 2000000) {
  throw new Error("Incomplete time zone reference data");
}
console.log({ zones: zones.size, days: dates.size, checked, ordinary, gaps, folds, failures });
if (failures > 0) process.exitCode = 1;
