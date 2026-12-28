import { coalesce, externalCalendar, type Interval } from "./calendarModel";
import { CalendarError } from "./errors";
import { unavailable, type FreeBusy } from "./freeBusy.server";
import type { Store, MediaWrite, Access } from "./store.server";
import type { CalendarState } from "./model";
import { iso } from "./time";

// Fixed UTC windows avoid sending the exact appointment to a calendar service.
// Reuse a short-lived result when browsing. Holds and bookings always fetch
// again. A failed or incomplete check never falls back to an older interval.
const WINDOW = 28 * 86400000;
const MAX_WINDOWS = 64;
const MAX_AGE = 15000;
class NeedWindows extends Error {
  constructor(readonly missing: number[]) {
    super("Availability required");
  }
}
type Loaded = { time: number; intervals: Interval[] };

export function checkedStore(store: Store, read: FreeBusy, clock = Date.now): Store {
  const recent = new Map<number, Loaded>();
  const running = new Map<number, Promise<Loaded>>();
  async function fetchWindow(n: number, write: boolean) {
    if (!write) {
      const saved = recent.get(n);
      if (saved && clock() - saved.time < MAX_AGE) return saved;
      const active = running.get(n);
      if (active) return active;
    }
    recent.delete(n);
    running.delete(n);
    const time = clock();
    const request = read({ start: iso(n * WINDOW), end: iso((n + 1) * WINDOW) }).then(
      (intervals) => ({ time, intervals }),
    );
    if (!write) running.set(n, request);
    try {
      const data = await request;
      if (!write && running.get(n) === request) {
        if (recent.size >= MAX_WINDOWS) recent.delete(recent.keys().next().value!);
        recent.set(n, data);
      }
      return data;
    } catch {
      return unavailable();
    } finally {
      if (running.get(n) === request) running.delete(n);
    }
  }
  return {
    media: (id) => store.media(id),
    close: () => store.close(),
    async run<T>(mode: Access, fn: (s: CalendarState) => T, media?: MediaWrite): Promise<T> {
      const write = mode === true;
      const loaded = new Map<number, Loaded>();
      for (let pass = 0; pass < 4; pass++) {
        const missing = new Set<number>();
        const intervals = coalesce([...loaded.values()].flatMap((x) => x.intervals));
        try {
          return await store.run(
            mode,
            (s) => {
              externalCalendar.set(s, {
                intervals,
                include(start, end) {
                  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
                    unavailable();
                  for (
                    let n = Math.floor(start / WINDOW);
                    n <= Math.floor((end - 1) / WINDOW);
                    n++
                  ) {
                    if (!loaded.has(n)) missing.add(n);
                    if (missing.size + loaded.size > MAX_WINDOWS) unavailable();
                  }
                },
              });
              try {
                const value = fn(s);
                if (missing.size) throw new NeedWindows([...missing]);
                // Do not authorize a write against an old check after contention.
                if (write && [...loaded.values()].some((x) => clock() - x.time >= MAX_AGE))
                  unavailable();
                return value;
              } catch (e) {
                // Busy ranges can introduce new optimized slot boundaries. A
                // conflict from the provisional run can change after the read.
                if (e instanceof CalendarError && e.status === 409 && missing.size)
                  throw new NeedWindows([...missing]);
                throw e;
              } finally {
                externalCalendar.delete(s);
              }
            },
            media,
          );
        } catch (e) {
          if (!(e instanceof NeedWindows)) throw e;
          if (pass === 3) return unavailable();
          // The store rolled back and released its lock. No network requests
          // run in a transaction. Recheck all local rules on a new snapshot.
          const queue = e.missing;
          const worker = async () => {
            for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
              const data = await fetchWindow(n, write);
              loaded.set(n, data);
            }
          };
          await Promise.all([worker(), worker()]);
        }
      }
      return unavailable();
    },
  };
}
