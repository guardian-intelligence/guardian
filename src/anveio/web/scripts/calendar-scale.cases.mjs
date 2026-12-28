import { expect } from "vitest";
// Optional benchmark for the local handlers. Only uses the same memory DB
// and temporary PostgreSQL cluster as the integration tests.
export async function measureCalendar(db, env, { ok, booking, event }) {
  const count = Number(process.env.CALENDAR_SCALE);
  if (!Number.isSafeInteger(count) || count < 1 || count > 10000)
    throw Error("Choose between 1 and 10000 historical meetings.");
  const minutes = (time, n) => new Date(Date.parse(time) + 60000 * n).toISOString();
  const make = (path, body) => ok(path, "POST", body, {}, env);
  const fresh = {
    ...env,
    store: { run: (mode, fn) => env.store.run(mode === "snapshot" ? false : mode, fn) },
  };
  let reader = env;
  const get = (path, h = {}) => ok(path, "GET", undefined, h, reader);
  const first = "2027-03-15T11:00:00.000Z";
  const past = "2026-12-30T11:00:00.000Z";
  const template = await make("!invites", { ...event, options: [minutes(first, -1440)] });
  const booked = await make("bookings", booking(template.id, minutes(first, -1440)));
  // Use actual persisted records as templates. Give each historical meeting
  // its own consumed one-off invitation, booking, guest and audit entry.
  const size = await env.store.run(true, (s) => {
    const source = s.events.find((e) => e.id === template.id);
    const copy = s.bookings.find((b) => b.uid === booked.uid);
    const log = s.linkChanges.find((row) => row.eventTypeId === source.id);
    for (let i = 0; i < count; i++) {
      const id = crypto.randomUUID(),
        uid = crypto.randomUUID(),
        receiptId = crypto.randomUUID();
      const start = minutes(past, -i * 360),
        end = minutes(start, 30),
        createdAt = minutes(start, -1440);
      const title = "Past meeting " + i;
      s.events.push({ ...source, id, slug: "past-" + id, title, options: [start], createdAt });
      if (log)
        s.linkChanges.push({ ...log, id: crypto.randomUUID(), eventTypeId: id, at: createdAt });
      s.bookings.push({
        ...copy,
        uid,
        receiptId,
        eventTypeId: id,
        start,
        end,
        createdAt,
        updatedAt: createdAt,
        title,
        attendee: { ...copy.attendee, email: "person" + i + "@example.test" },
        history: copy.history.map((h) => ({ ...h, at: createdAt })),
      });
    }
    return Buffer.byteLength(JSON.stringify(s));
  });
  const e = await make("!invites", {
    ...event,
    options: [first, minutes(first, 80), minutes(first, 240)],
  });
  const query = new URLSearchParams({ lengthInMinutes: "30" });
  for (let i = 0; i < 25; i++) query.append("start", minutes(first, 30 * i - 180));
  const upcoming = await env.store.run("snapshot", (s) =>
    s.bookings
      .filter(
        (b) =>
          ["accepted", "pending"].includes(b.status) && b.end > new Date(env.now()).toISOString(),
      )
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 6)
      .map((b) => b.uid),
  );
  const linkCount = await env.store.run("snapshot", (s) => s.events.length);
  const links = await get("!workspace?view=links");
  expect(links.total).toBe(linkCount);
  expect(links.events).toHaveLength(Math.min(25, linkCount));
  const linkBytes = Buffer.byteLength(JSON.stringify(links));
  const bytes = (row) => Buffer.byteLength(JSON.stringify(row));
  const list = (payload) => ok("!workspace/bookings", "POST", payload, {}, reader);
  const page = { view: "list", filters: [{ id: "category", type: "singleSelect", value: "Past" }] };
  const grid = { view: "calendar", date: "2027-03-14", span: "Week" };
  const meta = await get("!workspace?view=bookings");
  const previousBytes = bytes(await get("!workspace"));
  const bookingBytes = {
    previous: previousBytes,
    index: bytes(meta),
    page: bytes(await list(page)),
    week: bytes(await list(grid)),
  };
  if (count >= 500)
    expect(bookingBytes.index + bookingBytes.page).toBeLessThan(previousBytes / 100);
  const panels = {};
  for (const view of ["apps", "settings", "availability", "summary", "insights"]) {
    panels[view] = bytes(await get("!workspace?view=" + view));
    expect(panels[view]).toBeLessThan(view === "insights" ? 8192 : 4096);
  }
  const stats = {};
  let label = "";
  async function sample(name, operation, n = 11) {
    const samples = [];
    // Warm query plans and the application code first.
    await operation(-1);
    for (let i = 0; i < n; i++) {
      const t = performance.now();
      await operation(i);
      samples.push(performance.now() - t);
    }
    samples.sort((a, b) => a - b);
    stats[label + name] = {
      median: +samples[Math.floor(n / 2)].toFixed(2),
      p90: +samples[Math.floor(0.9 * n)].toFixed(2),
    };
  }
  // The only difference in the comparison is reusing committed data.
  // Each handler still checks the clock, identity and provider every time.
  for (const [prefix, input] of [
    ["fresh.", fresh],
    ["warm.", env],
  ]) {
    reader = input;
    label = prefix;
    await sample("profile", async () => {
      expect(await get("!me")).toHaveProperty("name");
    });
    await sample("composer", async () => {
      expect(await get("!workspace?view=composer")).toHaveProperty("profile");
    });
    await sample("home", async () => {
      expect((await get("!workspace?view=home")).next.map((b) => b.uid)).toEqual(upcoming);
    });
    await sample("links", async () => {
      const index = await get("!workspace?view=links");
      expect(index.total).toBe(linkCount);
      expect(index.events).toHaveLength(Math.min(25, linkCount));
    });
    await sample("bookingIndex", async () => {
      expect((await get("!workspace?view=bookings")).events).toHaveLength(
        linkCount <= 50 ? linkCount : 25,
      );
    });
    await sample("bookingList", async () => {
      expect((await list(page)).total).toBe(count);
    });
    await sample("bookingGrid", async () => {
      expect((await list(grid)).bookings).toHaveLength(1);
    });
    await sample("week", async () => {
      const checks = await get("!invites/week?from=2027-03-15&lengthInMinutes=30&timeZone=UTC");
      expect(checks).toHaveLength(336);
      expect(checks.find((row) => row.start === first)?.available).toBe(false);
    });
    await sample("appointment", async () => {
      expect((await get("!workspace?view=appointment&uid=" + booked.uid)).booking.uid).toBe(
        booked.uid,
      );
    });
    await sample("preview", async () => {
      expect((await get("!invites/availability?" + query)).length).toBe(25);
    });
    await sample("suggest", async () => {
      expect(
        (await get("!invites/suggestions?from=2027-03-15&days=7&lengthInMinutes=30&timeZone=UTC"))
          .starts.length,
      ).toBeGreaterThan(0);
    });
    await sample("status", async () => {
      expect((await get("!invites/" + e.id + "/status")).state).toBe("open");
    });
    await sample("guest", async () => {
      expect((await get("i/" + e.id)).options.length).toBe(3);
    });
    await sample("receipt", async () => {
      expect((await get("guest", { "x-anveio-booking": booked.receiptId })).uid).toBe(booked.uid);
    });
    await sample("revision", async () => {
      expect(await get("!workspace/revision")).toBeTruthy();
    });
  }
  label = "";
  const made = [];
  await sample("create", async (i) => {
    const start = minutes(first, 1440 + 60 * i);
    const item = await make("!invites", { ...event, options: [start] });
    made.push([item.id, start]);
  });
  await sample("claim", async () => {
    const [id, start] = made.shift();
    expect((await make("bookings", booking(id, start))).start).toBe(start);
  });
  // Report first reads separately. Exclude the write from this timing.
  const cold = [];
  for (let i = 0; i < 7; i++) {
    await ok("!me", "PATCH", { name: "Organizer " + i }, {}, env);
    const t = performance.now();
    const response = await get("!workspace?view=composer");
    cold.push(performance.now() - t);
    expect(response.profile.name).toBe("Organizer " + i);
  }
  cold.sort((a, b) => a - b);
  stats.coldComposer = { median: +cold[3].toFixed(2), p90: +cold[6].toFixed(2) };
  expect((await get("!bookings?status=past")).length).toBe(Math.min(50, count));
  if (process.env.CALENDAR_SCALE_LIMITS) {
    const link = await make("!event-types", {
      ...event,
      windowDays: 366,
      slotInterval: 1,
      lengthInMinutes: 1,
    });
    await ok(
      "!me/booking-limits",
      "PATCH",
      { perDay: 12, perWeek: 40, perMonth: 100, perYear: 1000 },
      {},
      env,
    );
    await get("!me");
    const path = "slots?eventTypeId=" + link.id + "&timeZone=Asia/Kathmandu";
    const started = performance.now();
    const days = await get(path + "&format=days");
    const elapsed = performance.now() - started;
    expect(days.length).toBeGreaterThan(250);
    stats.limitedYear = { dates: days.length, elapsed: +elapsed.toFixed(2) };
  }
  console.log(
    "calendar-scale",
    JSON.stringify({ db, count, bytes: size, linkBytes, bookingBytes, panels, ms: stats }),
  );
}
