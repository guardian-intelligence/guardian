import { expect } from "@playwright/test";
export async function assistantFlow({
  hostPage,
  guest,
  url,
  button,
  label,
  visit,
  expectGuestTools,
}) {
  const headers = { "x-anveio-workspace": "local" },
    api = url + "/api/v2/";
  const post = async (path, data) => {
    const res = await hostPage.request.post(api + path, { headers, data });
    const result = await res.json();
    expect(res.ok(), JSON.stringify(result.error)).toBeTruthy();
    return result.data;
  };
  const title = "Interview practice",
    slug = "interview-practice";
  const anchor = new Date(Date.now() + 183 * 86400000);
  while (anchor.getUTCDay() !== 1) anchor.setUTCDate(anchor.getUTCDate() + 1);
  const day = (n) => new Date(+anchor + n * 86400000).toISOString().slice(0, 10);
  const schedule = await post("schedules", { name: "UTC mornings", timeZone: "UTC" });
  await post("event-types", {
    title,
    slug,
    scheduleId: schedule.id,
    from: day(0),
    to: day(30),
    windowDays: 366,
    lengthInMinutes: 30,
    lengthInMinutesOptions: [45],
  });
  const link = url + "/p/anveio/" + slug + "?from=" + day(0) + "&date=" + day(0) + "&timeZone=UTC";
  const calls = [],
    writes = [];
  const count = (r) => {
    if (r.url().startsWith(api + "slots?")) calls.push(new URL(r.url()).searchParams);
    if (r.method() !== "GET" && r.url().startsWith(api))
      writes.push(r.method() + " " + new URL(r.url()).pathname);
  };
  const read = (name, input = {}) =>
    guest.evaluate(([name, input]) => window.readCalendarTool(name, input), [name, input]);
  const expected = ["get_event_details", "list_available_times", "select_time"];
  guest.on("request", count);
  await guest.goto(link);
  await expect(guest.locator(".av-slot").first()).toBeVisible();
  await expectGuestTools();
  const contract = await guest.evaluate(() =>
    [...window.calendarTestTools.values()].map((t) => ({
      name: t.name,
      schema: t.inputSchema,
      read: t.annotations.readOnlyHint,
    })),
  );
  expect(contract.map((c) => c.name).sort()).toEqual(expected);
  const select = contract.find((c) => c.name === "select_time");
  expect(select.schema).toMatchObject({
    required: ["time"],
    properties: { time: { format: "date-time" } },
    additionalProperties: false,
  });
  expect(select.read).toBe(false);
  expect(contract.filter((c) => c.read)).toHaveLength(2);
  expect(await read("get_event_details")).toEqual({ title, durationMinutes: 30, timezone: "UTC" });
  const before = calls.length;
  const { dates } = await read("list_available_times");
  expect(dates.map((d) => d.date)).toEqual([0, 1, 2, 3, 4, 7, 8].map(day));
  expect(calls.length - before).toBeLessThanOrEqual(2);
  expect(dates.flatMap((d) => d.times).every((t) => t.endsWith(".000Z"))).toBe(true);
  expect(await read("list_available_times", { date: day(7) })).toEqual(dates[5]);
  expect(await read("list_available_times", { date: day(6) })).toEqual({ date: day(6), times: [] });
  const time = dates[5].times[0];
  expect(time).toBeTruthy();
  for (const [name, args] of [
    ["list_available_times", { date: "2026-02-30" }],
    ["get_event_details", { private: "contact" }],
    ["select_time", { start: time }],
    ["select_time", { time, confirm: true }],
    ["select_time", { time: day(7) + "T01:00:00Z" }],
    ["select_time", { time: "tomorrow" }],
  ])
    await expect(read(name, args)).rejects.toThrow();
  const blocked = await guest.evaluate(async (time) => {
    const controller = new AbortController();
    controller.abort();
    try {
      await window.readCalendarTool("select_time", { time }, { signal: controller.signal });
      return false;
    } catch {
      return true;
    }
  }, time);
  expect(blocked).toBe(true);

  // Simulate a page interaction while the tool reads a different day.
  // A successful old lookup must never make a hold with the earlier settings.
  let resume, paused;
  const wait = new Promise((r) => (resume = r)),
    seen = new Promise((r) => (paused = r));
  const match = "**/calendar/api/v2/slots?*";
  const delay = async (route) => {
    if (new URL(route.request().url()).searchParams.get("displayFrom") !== day(7))
      return route.fallback();
    const response = await route.fetch();
    paused();
    await wait;
    return route.fulfill({ response });
  };
  await guest.route(match, delay);
  const attempt = read("select_time", { time }).then(
    () => "selected",
    (e) => e.message,
  );
  try {
    expect(await Promise.race([seen.then(() => "paused"), attempt])).toBe("paused");
    await button(guest, "45m").click();
    await expect(button(guest, "45m")).toHaveAttribute("aria-pressed", "true");
    await expect(guest.locator(".av-slot").first()).toBeVisible();
  } finally {
    resume();
  }
  expect(await attempt).toMatch(/booking page changed/);
  await guest.unroute(match, delay);
  expect(await read("get_event_details")).toEqual({ title, durationMinutes: 45, timezone: "UTC" });
  await guest.evaluate(() => {
    window.oldCalendarTool = window.calendarTestTools.get("select_time");
  });
  await button(guest, "Check my calendar").click();
  await expect.poll(() => guest.evaluate(() => window.calendarTestTools.size)).toBe(0);
  await button(guest, "Cancel").click();
  await expect.poll(() => guest.evaluate(() => window.calendarTestTools.size)).toBe(3);
  await expect(
    guest.evaluate((time) => window.oldCalendarTool.execute({ time }), time),
  ).rejects.toThrow(/booking page changed/);
  expect(writes).toEqual([]);
  const current = (await read("list_available_times", { date: day(0) })).times[0];
  const result = await read("select_time", { time: current.replace(".000Z", "+00:00") });
  expect(result).toEqual({
    start: current,
    end: new Date(Date.parse(current) + 45 * 60000).toISOString(),
    confirmationRequired: true,
  });
  await expect(label(guest, "Your name *")).toBeVisible();
  await expect.poll(() => guest.evaluate(() => window.calendarTestTools.size)).toBe(0);
  expect(writes).toEqual(["POST /calendar/api/v2/slots/reservations"]);
  await button(guest, "Back").click();
  await expect(guest.locator(".av-slot").first()).toBeVisible();
  guest.off("request", count);
  if (process.env.CALENDAR_NATIVE_TOOLS === "1") {
    const page = await visit(940, 850, "America/New_York", "light");
    try {
      await page.goto(link);
      await expect(page.locator(".av-slot").first()).toBeVisible();
      const names = () =>
        page.evaluate(async () =>
          (await document.modelContext.getTools()).map((t) => t.name).sort(),
        );
      const execute = (name, input = {}) =>
        page.evaluate(
          async ([name, input]) => {
            const c = document.modelContext;
            const tool = (await c.getTools()).find((t) => t.name === name);
            const output = await c.executeTool(tool, input);
            return JSON.parse(JSON.parse(output).content[0].text);
          },
          [name, input],
        );
      await expect.poll(names).toEqual(expected);
      expect(await execute("get_event_details")).toEqual({
        title,
        durationMinutes: 30,
        timezone: "UTC",
      });
      const listing = await execute("list_available_times");
      expect(listing.dates).toEqual(dates);
      expect(await execute("list_available_times", { date: day(7) })).toEqual(dates[5]);
      const selected = await execute("select_time", { time });
      expect(selected).toMatchObject({ start: time, confirmationRequired: true });
      await expect(label(page, "Your name *")).toBeVisible();
      await expect.poll(names).toEqual([]);
      await button(page, "Back").click();
      await expect.poll(names).toEqual(expected);
      console.log("Passed native WebMCP discovery, execution and registration lifecycle.");
    } finally {
      await page.context().close();
    }
  }
  console.log(
    "Passed seven-day browser tool answers, dense lookup batching, stale actions, aborted reads and explicit confirmation.",
  );
}
