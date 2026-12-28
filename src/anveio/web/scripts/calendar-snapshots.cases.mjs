import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sqliteStore } from "../src/calendar/store.server";
import { testSignOut } from "./calendar-session.cases.mjs";

async function checkIsolation(a, b) {
  const view = (store) => store.run("snapshot", (s) => s);
  const before = await view(a);
  const label = before.profile.name;
  const slots = before.schedules[0].availability;
  expect(slots.length).toBeGreaterThan(0);
  expect(() => {
    slots[0].days.pop();
  }).toThrow();
  expect(() => {
    before.profile.name = "Mutation";
  }).toThrow();
  // Projections run with a disposable object, even when backed by a
  // frozen snapshot. Never share request-scoped provider state.
  before.profile = null;
  const again = await view(a);
  expect(again.profile.name).toBe(label);
  expect(again.schedules[0].availability).toBe(slots);
  await a.run(false, (s) => {
    s.profile.name = "Temporary";
  });
  expect((await view(a)).profile.name).toBe(label);
  await expect(
    b.run(true, (s) => {
      s.profile.name = "Rollback";
      throw Error("rolled back");
    }),
  ).rejects.toThrow("rolled back");
  expect((await view(a)).profile.name).toBe(label);
  await b.run(true, (s) => {
    s.profile.name = "Separate connection";
  });
  expect((await view(a)).profile.name).toBe("Separate connection");
  expect(again.profile.name).toBe(label);
  await a.run(true, (s) => {
    s.profile.name = label;
  });
  expect((await view(a)).profile.name).toBe(label);
  expect((await view(b)).profile.name).toBe(label);
  await testSignOut(a, b);
}
async function observe(a, b, { ok, booking, event, call }) {
  const at = "2027-04-03T12:00:00.000Z";
  const e = await ok("!invites", "POST", { ...event, options: [at] }, {}, a);
  const path = "i/" + e.id;
  const status = "!invites/" + e.id + "/status";
  const fetchStatus = async () => (await ok(status, "GET", undefined, {}, a)).state;
  expect((await ok(path, "GET", undefined, {}, a)).options).toHaveLength(1);
  expect(await fetchStatus()).toBe("open");
  const hold = await ok("slots/reservations", "POST", { slotStart: at, eventTypeId: e.id }, {}, b);
  expect((await ok(path, "GET", undefined, {}, a)).options).toHaveLength(0);
  const saved = await ok(
    "bookings",
    "POST",
    { ...booking(e.id, at), reservationUid: hold.uid },
    {},
    b,
  );
  expect((await call(path, "GET", undefined, {}, a)).status).toBe(410);
  expect(await fetchStatus()).toBe("accepted");
  await ok("guest/cancel", "POST", {}, { "x-anveio-booking": saved.receiptId }, b);
  expect(await fetchStatus()).toBe("cancelled");
}
export default function snapshotsCases(fixture) {
  it("revalidates frozen snapshots across local connections and rollbacks", async () => {
    const dir = mkdtempSync(join(tmpdir(), "calendar-snapshot-"));
    const file = join(dir, "history.sqlite");
    const a = sqliteStore(file),
      b = sqliteStore(file);
    try {
      await checkIsolation(a, b);
      await observe(
        { ...fixture.current(), store: a },
        { ...fixture.current(), store: b },
        fixture,
      );
    } finally {
      await a.close();
      await b.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("re-evaluates deadlines and guest eligibility on the same committed version", async () => {
    const e = await fixture.makeInvite();
    const name = "i/" + e.id;
    const get = () => fixture.ok(name);
    expect((await get()).options).toHaveLength(2);
    fixture.setNow(fixture.first);
    expect((await get()).options.map((x) => x.start)).toEqual([fixture.next]);
    fixture.setNow(fixture.next);
    expect((await fixture.call(name)).status).toBe(410);
  });
}
export async function snapshotsPostgres(a, b, db, fixture) {
  await checkIsolation(a.store, b.store);
  await observe(a, b, fixture);
  // An independent writer that only knows the resource schema must not
  // leave an authenticated read or a private link in a stale state.
  const me = async () => (await fixture.ok("!me", "GET", undefined, {}, a)).name;
  // GET me includes the derived defaultScheduleId. It is not a field of
  // the persisted profile, so restore the original bytes after this test.
  const [{ body }] = await db`select body from anveio_calendar_v1 where kind='profile'`;
  const profile = JSON.parse(body);
  expect(profile).not.toHaveProperty("defaultScheduleId");
  const update = (name) =>
    db`update anveio_calendar_v1 set body=${JSON.stringify({ ...profile, name })} where kind='profile'`;
  // A dump from another cluster can contain exactly the transaction number
  // of the first edit after restore. Hold that transaction open to model
  // this deterministically, without guessing which ID PostgreSQL assigns.
  await db.begin(async (tx) => {
    const [{ xid }] = await tx`select pg_current_xact_id()::text as xid`;
    await db`update anveio_calendar_revision_v1 set stamp=${xid} where singleton`;
    expect(await me()).toBe(profile.name);
    await tx`update anveio_calendar_v1 set body=${JSON.stringify({ ...profile, name: "First change after restore" })} where kind='profile'`;
  });
  expect(await me()).toBe("First change after restore");
  await update("Database update");
  expect(await Promise.all(Array.from({ length: 12 }, me))).toEqual(
    Array(12).fill("Database update"),
  );
  await expect(
    db.begin(async (tx) => {
      await tx`delete from anveio_calendar_v1 where kind='profile'`;
      expect(await me()).toBe("Database update");
      throw Error("abort");
    }),
  ).rejects.toThrow("abort");
  expect(await me()).toBe("Database update");
  await db`update anveio_calendar_v1 set body=${body} where kind='profile'`;
  expect(await me()).toBe(profile.name);
  expect(await a.store.run("snapshot", (s) => s.profile)).toEqual(profile);
  const verified = await fixture.ok("!me", "PATCH", { name: profile.name }, {}, b);
  expect(verified.name).toBe(profile.name);
}
