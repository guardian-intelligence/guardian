import { expect } from "@playwright/test";
export async function comparisonFlow({
  hostPage,
  guest,
  url,
  button,
  label,
  shot,
  visit,
  expectGuestTools,
}) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  async function post(path, data) {
    const response = await hostPage.request.post(api + path, { headers, data });
    const json = await response.json();
    expect(response.ok(), JSON.stringify(json.error)).toBeTruthy();
    return json.data;
  }
  const day = 86400000;
  const future = Math.floor(Date.now() / day) * day;
  const date = (n) => new Date(future + n * day).toISOString().slice(0, 10);
  const at = (time) => date(247) + "T" + time + ":00.000Z";
  const stamp = (n, time) => date(n).replaceAll("-", "") + "T" + time + "00Z";
  const invite = await post("invites", {
    title: "Scope review",
    timeZone: "UTC",
    lengthInMinutes: 30,
    options: [at("14:13"), at("15:13"), at("16:13")],
  });
  const address = url + "/i/" + invite.id;
  const ics = (...events) =>
    Buffer.from(["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n"));
  const item = (start, end, extra = []) => [
    "BEGIN:VEVENT",
    "UID:secret-" + start,
    "SUMMARY:SensitiveGuestMarker",
    "DTSTART:" + stamp(247, start),
    "DTEND:" + stamp(247, end),
    ...extra,
    "END:VEVENT",
  ];
  const file = ics(
    ...item("1440", "1456", ["ATTACH:https://private.example.invalid/never-fetch"]),
    ...item("1501", "1534", ["TRANSP:TRANSPARENT"]),
    ...item("1643", "1647"),
  );
  const choose = (p, buffer) =>
    label(p, "Calendar file (.ics)").setInputFiles({
      name: "private-marker.ics",
      mimeType: "text/calendar",
      buffer,
    });
  const check = (p) => button(p, "Check my calendar");
  const compare = async (p, buffer) => {
    await choose(p, buffer);
    await expect(p.getByRole("status", { name: "Calendar check" })).toBeVisible();
    await button(p, "Compare times").click();
    await expect(button(p, "Calendar compared")).toBeVisible();
    await expect(p.locator("input[type=file]")).toHaveCount(0);
    await expect(p.getByText("SensitiveGuestMarker")).toHaveCount(0);
  };
  const conflicts = (p) => p.locator('.av-slot[data-local="busy"]');
  const edits = [],
    requests = [];
  const record = (r) => {
    requests.push([r.url(), r.headers(), r.postData()]);
    if (r.method() !== "GET") edits.push(r.method());
  };
  const tools = () =>
    guest.evaluate(async () => {
      const tools = window.calendarTestTools;
      return Promise.all(
        ["get_event_details", "list_available_times"].map((k) => tools.get(k).execute({})),
      );
    });
  const preventLeaks = async (...other) => {
    const storage = await guest.evaluate(() => [localStorage, sessionStorage, document.cookie]);
    expect(JSON.stringify([storage, requests, ...other])).not.toMatch(
      /private-marker|SensitiveGuestMarker|never-fetch|VCALENDAR|localFlag|comparedCalendar|av-file-flag|T14:40:00\.000Z|T14:56:00\.000Z|T144000Z|T145600Z|\.ics"/i,
    );
  };
  guest.on("request", record);
  try {
    await guest.goto(address + "?timeZone=America%2FNew_York");
    await expect(guest.locator(".av-slot")).toHaveCount(3);
    await expectGuestTools();
    const before = await tools();
    await check(guest).click();
    await choose(guest, Buffer.alloc(2 * 1024 * 1024 + 1));
    const dialog = guest.getByRole("dialog", { name: "Check my calendar" });
    await expect(dialog.getByRole("alert")).toContainText("2 MB");
    await choose(guest, ics());
    await expect(dialog.getByRole("alert")).toContainText("No events");
    await expect(button(guest, "Compare times")).toBeDisabled();
    await expect.poll(() => guest.evaluate(() => window.calendarTestTools.size)).toBe(0);
    await compare(guest, file);
    await expect(conflicts(guest)).toHaveCount(1);
    await expect(guest.locator(".av-slot").first()).toContainText("Busy");
    await expectGuestTools();
    const after = await tools();
    expect(after).toEqual(before);
    expect(edits).toHaveLength(0);
    await preventLeaks(after);
    const arrows = await guest.locator(".av-slot").evaluateAll((rows) =>
      rows.map((row) => {
        const icon = row.querySelector("svg").getBoundingClientRect();
        const rect = row.getBoundingClientRect();
        return { x: icon.x, y: Math.abs(rect.y + rect.height / 2 - icon.y - icon.height / 2) };
      }),
    );
    expect(arrows.every((a) => Math.abs(a.x - arrows[0].x) < 1 && a.y < 1)).toBe(true);
    await shot(guest, "compare-phone");
    await guest.getByRole("button", { name: /^Time zone,/ }).click();
    await label(guest, "Search time zones").fill("Tokyo");
    await button(guest, "Asia/Tokyo").click();
    await expect(button(guest, "Time zone, Asia/Tokyo")).toBeVisible();
    await expect(conflicts(guest)).toHaveCount(1);
    await conflicts(guest).click();
    await expect(guest.getByText("This time overlaps your calendar file.")).toBeVisible();
    await button(guest, "Back").click();
    await button(guest, "Calendar compared").click();
    await compare(guest, ics(...item("1522", "1541")));
    await expect(guest.locator(".av-slot").nth(1)).toContainText("Busy");
    await expect(conflicts(guest)).toHaveCount(1);
    await button(guest, "Clear calendar comparison").click();
    await expect(conflicts(guest)).toHaveCount(0);
    await check(guest).click();
    await compare(guest, file);
    await guest.reload();
    await expect(check(guest)).toBeVisible();
    await expect(conflicts(guest)).toHaveCount(0);
    await check(guest).click();
    await compare(guest, file);
    await guest.locator(".av-slot").last().click();
    await label(guest, "Your name *").fill("Morgan");
    await label(guest, "Email address *").fill("compare@example.test");
    await button(guest, "Confirm").click();
    await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    expect(edits).toContain("POST");
    const saved = await hostPage.request.get(api + "bookings?eventTypeId=" + invite.id, {
      headers,
    });
    expect(saved.ok()).toBeTruthy();
    const result = await saved.json();
    expect(JSON.stringify(result)).toContain("compare@example.test");
    await preventLeaks(result);
  } finally {
    guest.off("request", record);
  }

  let n = 215;
  while (new Date(future + n * day).getUTCDay() !== 1) n++;
  const schedule = await post("schedules", { name: "Practice", timeZone: "UTC" });
  const slug = "morning-lab";
  await post("event-types", {
    title: "Morning lab",
    slug,
    scheduleId: schedule.id,
    from: date(n),
    windowDays: 366,
    lengthInMinutes: 30,
    recurrence: { frequency: "weekly", occurrences: 2, interval: 1 },
  });
  const link = url + "/p/anveio/" + slug + "?timeZone=UTC&date=" + date(n) + "&from=" + date(n);
  const intervals = ics(
    "BEGIN:VFREEBUSY",
    "FREEBUSY:" + stamp(n, "0900") + "/" + stamp(n, "0930"),
    "FREEBUSY:" + stamp(n + 7, "0900") + "/" + stamp(n + 7, "1000"),
    "END:VFREEBUSY",
  );
  for (const [w, h] of [
    [320, 680],
    [1360, 900],
  ]) {
    const p = await visit(w, h, "UTC", "dark", w < 400);
    try {
      await p.goto(link);
      await check(p).click();
      await compare(p, intervals);
      await expect(conflicts(p)).toHaveCount(1);
      if (w > 400) await shot(p, "compare-desktop");
      await conflicts(p).click();
      const list = p.getByRole("list", { name: "Meeting dates" });
      await expect(list.getByText("Busy in your file")).toHaveCount(2);
      await expect(p.getByText("2 times overlap your calendar file.")).toBeVisible();
      await button(p, "Replace meeting 2").click();
      const times = p.getByRole("group", { name: "Available replacements" });
      await expect(times.getByText("Busy").first()).toBeVisible();
      if (w < 400) await shot(p, "compare-compact");
      await button(p, "Back to series").click();
      await button(p, "Back").click();
      await expect(conflicts(p)).toHaveCount(1);
      await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await expect(check(p)).toBeVisible();
      await expect(conflicts(p)).toHaveCount(0);
    } finally {
      await p.context().close();
    }
  }
  console.log(
    "Passed guest-only calendar comparison, import errors, tools, privacy, zone changes, repeat conflicts and clear.",
  );
}
