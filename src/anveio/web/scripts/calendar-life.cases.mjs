import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import assert from "node:assert/strict";
import { sqliteStore } from "../src/calendar/store.server";

// No app internals determine expected choices. Every step below goes
// through the same organizer or guest handler used by the web app.
export default function lifecycleCases({ call, ok, booking }) {
  const source = process.env.CALENDAR_LIFECYCLE_CASES;
  if (!source) return;
  it("matches the minute-set lifecycle model for competing one-off links", async () => {
    const cases = readFileSync(source, "utf8")
      .trim()
      .split("\n")
      .map((r) => JSON.parse(r));
    expect(cases).toHaveLength(256);
    const failures = [];
    const counts = {};
    let steps = 0;
    const zero = Date.parse("2030-12-21T10:00:00Z");
    const at = (m) => new Date(zero + m * 60000).toISOString();
    for (const [seed, start, initial, trace] of cases) {
      let now = zero,
        where = "initial";
      const env = {
        store: sqliteStore(":memory:"),
        now: () => now,
        origin: "http://127.0.0.1:4268",
        local: true,
      };
      const ids = [],
        visitors = new Map(),
        meetings = [];
      const read = (path) => ok(path, "GET", undefined, {}, env);
      const verify = async (states) => {
        for (const [index, [state, times]] of states.entries()) {
          const id = ids[index];
          const owner = await read("!invites/" + id + "/status");
          assert.equal(owner.state, state, "owner status " + index);
          const visible = owner.options.filter((o) => o.available).map((o) => o.start);
          assert.deepEqual(visible, times.map(at), "organizer choices " + index);
          const page = await call("i/" + id, "GET", undefined, {}, env);
          assert.equal(page.status, state === "open" ? 200 : 410);
          if (page.ok)
            assert.deepEqual(
              (await page.json()).data.options.map((o) => o.start),
              visible,
              "guest choices " + index,
            );
        }
      };
      try {
        for (const item of start) {
          const result = await ok(
            "!invites",
            "POST",
            {
              title: "One meeting",
              lengthInMinutes: item.length,
              options: item.times.map(at),
              timeZone: "UTC",
              beforeEventBuffer: item.before,
              afterEventBuffer: item.after,
              minimumBookingNotice: item.notice,
              expiresAt: at(item.deadline),
              holdOptions: item.protect,
              ...(item.review ? { confirmationPolicy: { type: "always" } } : {}),
            },
            {},
            env,
          );
          ids.push(result.id);
        }
        await verify(initial);
        for (const [
          n,
          [action, index, visitor, value, minute, success, states],
        ] of trace.entries()) {
          now = zero + minute * 60000;
          where = [n, action, index, minute, visitor, JSON.stringify(value)].join(" ");
          steps++;
          const id = ids[index],
            path = "!invites/" + id;
          const held = "slots/reservations";
          const ticket = visitors.get(visitor);
          const post = (p, data) => call(p, "POST", data, {}, env);
          const patch = (p, data, headers = {}) => call(p, "PATCH", data, headers, env);
          const hold = { eventTypeId: id, slotStart: typeof value === "number" ? at(value) : null };
          let r;
          switch (action) {
            case "hold":
              r = await post(held, hold);
              break;
            case "release":
            case "outdated":
              r = await call(
                held + "/" + ticket,
                "DELETE",
                undefined,
                action === "outdated" ? { "x-anveio-hold-version": "999" } : {},
                env,
              );
              break;
            case "move":
              r = await patch(held + "/" + ticket, hold);
              break;
            case "book":
            case "accept":
              r = await post("bookings", {
                ...booking(id, at(value)),
                ...(action === "accept" ? { reservationUid: ticket } : {}),
              });
              break;
            case "confirm":
            case "decline":
            case "cancel":
              r = await post("!bookings/" + meetings[index] + "/" + action, {});
              break;
            case "unprotect":
              r = await patch(path, { holdOptions: false });
              break;
            case "edit":
              r = await patch(path, { options: value.map(at) });
              break;
            case "pause":
            case "resume":
              r = await patch(path, { enabled: action === "resume" });
              break;
            case "stale":
              r = await patch(path, { enabled: false }, { "if-match": "999" });
              break;
            case "tick":
              break;
            default:
              assert.fail("Unknown operation " + action);
          }
          if (r) {
            const result = await r.json();
            assert.ok(
              r.ok || [404, 409, 410, 412, 422].includes(r.status),
              "Unexpected error " + r.status,
            );
            assert.equal(
              r.ok,
              success,
              "operation " + action + " status " + r.status + " " + (result.error?.code ?? ""),
            );
            if (action === "hold" && r.ok) visitors.set(visitor, result.data.uid);
            if ((action === "book" || action === "accept") && r.ok)
              meetings[index] = result.data.uid;
            const key = action + (r.ok ? " ok" : " rejected");
            counts[key] = (counts[key] ?? 0) + 1;
          }
          await verify(states);
        }
      } catch (e) {
        failures.push({ seed, where, error: String(e).slice(0, 255) });
      } finally {
        await env.store.close();
      }
    }
    console.log("Independent one-off traces", cases.length, steps, counts);
    expect(failures.slice(0, 6), failures.length + " divergent traces").toEqual([]);
    expect(steps).toBe(8192);
  }, 180000);
}
