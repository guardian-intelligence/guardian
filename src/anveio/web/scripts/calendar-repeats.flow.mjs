import { createServer } from "node:http";
import { once } from "node:events";
import { expect } from "@playwright/test";
export async function repeatsFlow({ hostPage, url, visit, button, label, shot, drop }) {
  const headers = { "x-anveio-workspace": "local" },
    api = url + "/api/v2/";
  async function post(path, data) {
    const response = await hostPage.request.post(api + path, { headers, data });
    const json = await response.json();
    expect(response.ok(), JSON.stringify(json.error)).toBeTruthy();
    return json.data;
  }
  // Choose a Monday before the next New York clock change far enough from
  // the other browser fixtures. The host stays in UTC throughout the series.
  const day = 86400000,
    zone = "America/New_York",
    fmt = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "numeric", hourCycle: "h23" });
  let monday;
  for (let d = 75; d < 335; d++) {
    const t = Math.floor(Date.now() / day) * day + d * day + 12 * 3600000;
    if (new Date(t).getUTCDay() === 0 && fmt.format(t) !== fmt.format(t - day)) {
      monday = t - 6 * day;
      break;
    }
  }
  if (!monday) throw new Error("No future New York clock change");
  const date = (n) => new Date(monday + n * day).toISOString().slice(0, 10);
  const schedule = await post("schedules", { name: "Studio sessions", timeZone: "UTC" });
  const slug = "weekly-coaching";
  await post("event-types", {
    title: "Weekly coaching",
    slug,
    from: date(0),
    windowDays: 366,
    scheduleId: schedule.id,
    lengthInMinutes: 30,
    recurrence: { frequency: "weekly", occurrences: 4, interval: 1 },
  });
  await post("busy", {
    start: date(7) + "T12:00:00Z",
    end: date(7) + "T12:30:00Z",
    title: "Private lunch",
  });
  const route = url + "/p/anveio/" + slug + "?date=" + date(0) + "&from=" + date(0);
  const count = (page) => page.getByRole("combobox", { name: "Number of meetings" });
  const meetings = (page) => page.getByRole("region", { name: "Meetings in this series" });
  const booked = (page) => page.getByRole("heading", { name: "You’re booked" });
  const caption = (n) => "All confirmed dates (" + n + ")";
  const submit = async (page) => {
    await label(page, "Email address *").fill("studio@example.test");
    await button(page, "Confirm").click();
    await expect(booked(page)).toBeVisible({ timeout: 15000 });
  };
  const phone = await visit(390, 844, zone, "light", true);
  try {
    await phone.goto(route + "&timeZone=" + encodeURIComponent(zone));
    await expect(count(phone)).toHaveValue("4");
    await count(phone).selectOption("3");
    const wanted = phone.waitForResponse(
      (r) => r.url() === api + "slots/reservations" && r.request().method() === "POST",
    );
    await phone.locator(".av-slot").nth(6).click();
    const held = (await (await wanted).json()).data;
    expect(held.start).toBe(date(0) + "T12:00:00.000Z");
    const review = phone.locator(".av-review-repeats");
    const dates = review.locator(".av-series-rows li");
    await expect(review.getByRole("heading", { name: "Review your dates" })).toBeVisible();
    await expect(dates).toHaveCount(3);
    await expect(dates.nth(1)).toContainText("Time shift");
    await expect(dates.nth(1)).toContainText("Unavailable");
    await expect(phone.getByText("Private lunch")).toHaveCount(0);
    await expect(button(phone, "Continue")).toBeDisabled();
    await shot(phone, "repeat-review");
    await button(phone, "Replace meeting 2").click();
    const dialog = phone.getByRole("dialog", { name: "Replace meeting 2" });
    const times = dialog.getByRole("group", { name: "Available replacements" });
    await expect(times.getByRole("button").first()).toBeVisible();
    await shot(phone, "repeat-choices");
    const lost = drop(phone, api + "slots/reservations/" + held.uid + "/series", 1);
    await times.getByRole("button").first().click();
    await expect(dates.nth(1)).toContainText("Replaced", { timeout: 15000 });
    expect(lost.map((a) => a.status)).toEqual([200]);
    await phone.reload();
    await expect(dates.nth(1)).toContainText("Replaced");
    await expect(count(phone)).toHaveValue("3");
    await button(phone, "Continue").click();
    await label(phone, "Your name *").fill("Sam Guest");
    await button(phone, "Review dates").click();
    await expect(dates).toHaveCount(3);
    await button(phone, "Continue").click();
    await expect(label(phone, "Your name *")).toHaveValue("Sam Guest");
    await submit(phone);
    const area = meetings(phone);
    const check = async (n) => {
      const link = area.getByRole("link", { name: caption(n) });
      await expect(link).toBeVisible();
      const ics = decodeURIComponent(
        (await link.getAttribute("href")).split(",").slice(1).join(","),
      );
      expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(n);
      expect(ics).not.toContain(held.uid);
      expect(ics).not.toContain(phone.url().split("#")[1].split(",")[0]);
      return ics;
    };
    await expect(area.locator(".av-series-rows a")).toHaveCount(3);
    const first = await check(3);
    expect(first).toContain(date(0).replaceAll("-", "") + "T120000Z");
    expect(first).toContain(date(7).replaceAll("-", "") + "T090000Z");
    await shot(phone, "repeat-receipt");
    await button(phone, "Cancel booking").click();
    await button(phone, "Yes, cancel").click();
    await expect(area.getByText("Cancelled", { exact: true })).toHaveCount(1);
    const after = await check(2);
    expect(after).not.toContain(date(0).replaceAll("-", "") + "T120000Z");
    expect(after).toContain(date(7).replaceAll("-", "") + "T090000Z");
  } finally {
    await phone.context().close();
  }
  const server = createServer((_, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      '<!doctype html><html lang="en"><title>Local studio</title><script>window.messages=[];window.addEventListener("message",e=>messages.push(e.data));</script><main><h1 style="font:18px system-ui">Studio coaching</h1><iframe title="Coaching" width="1120" height="900" src="' +
        route +
        "&timeZone=UTC&embed=1&parentOrigin=" +
        encodeURIComponent(parent) +
        '"></iframe></main></html>',
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const parent = "http://127.0.0.1:" + server.address().port;
  const other = await hostPage
    .context()
    .browser()
    .newContext({ colorScheme: "dark", timezoneId: "UTC", viewport: { width: 1180, height: 960 } });
  const faults = [];
  try {
    await other.route("**/*", (r) => {
      if (![parent, new URL(url).origin].includes(new URL(r.request().url()).origin)) {
        faults.push("Outside request");
        return r.abort();
      }
      return r.continue();
    });
    const page = await other.newPage();
    page.on("pageerror", (e) => faults.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(parent);
    const frame = page.frameLocator("iframe");
    await count(frame).selectOption("2");
    await expect(button(frame, "Check my calendar")).toHaveCount(0);
    await frame.locator(".av-slot").nth(12).click();
    await expect(frame.locator(".av-series-rows li")).toHaveCount(2);
    await shot(page, "repeat-embed");
    await button(frame, "Continue").click();
    await label(frame, "Your name *").fill("Sam Guest");
    await submit(frame);
    await expect(meetings(frame).getByRole("link", { name: caption(2) })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.messages.some((m) => m.event === "confirmed")))
      .toBeTruthy();
    const messages = await page.evaluate(() => window.messages);
    for (const item of messages)
      expect(Object.keys(item).filter((k) => !["event", "channel", "height"].includes(k))).toEqual(
        [],
      );
    expect(faults).toEqual([]);
  } finally {
    await other.close();
    server.close();
  }
}
