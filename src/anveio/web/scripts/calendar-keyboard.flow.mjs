import { expect } from "@playwright/test";
export async function keyboardFlow({ hostPage, url, button, label, shot, visit }) {
  const h = hostPage;
  await h.goto(url);
  const dates = h.locator(".av-grid");
  const times = h.locator(".av-time-list .av-scroll");
  const entry = (group) => group.locator('button[tabindex="0"]:enabled');
  const keyed = (group, date) => group.locator('[data-day="' + date + '"]');
  const day = (date, n) =>
    new Date(Date.parse(date + "T12:00:00Z") + 86400000 * n).toISOString().slice(0, 10);
  const key = (name) => h.keyboard.press(name);
  for (let i = 0; i < 6; i++) await button(h, "Next month").click();
  await expect(entry(dates)).toHaveCount(1);
  const base = await entry(dates).getAttribute("data-day");
  await entry(dates).focus();
  await key("ArrowRight");
  await key("ArrowDown");
  await expect(keyed(dates, day(base, 8))).toBeFocused();
  await key("PageDown");
  const later = await entry(dates).getAttribute("data-day");
  expect(later.slice(-2)).toBe("09");
  expect(later).not.toBe(day(base, 8));
  await expect(entry(dates)).toBeFocused();
  await key("PageUp");
  await key("Enter");
  await expect(keyed(dates, day(base, 8))).toHaveAttribute("aria-pressed", "true");
  await expect(entry(times)).toHaveCount(1);
  await key("Tab");
  await expect(button(h, "12h")).toBeFocused();
  await key("Tab");
  await key("Tab");
  await expect(entry(times)).toBeFocused();
  await key("Home");
  await expect(button(h, "8:00am")).toBeFocused();
  await key("ArrowDown");
  await key("Enter");
  await expect(button(h, "8:30am")).toHaveAttribute("aria-pressed", "true");
  await key("End");
  await expect(button(h, "8:00pm")).toBeFocused();
  await key("ArrowUp");
  await key("Space");
  await expect(button(h, "7:30pm")).toHaveAttribute("aria-pressed", "true");
  await expect(button(h, "Create link")).toBeEnabled();
  await shot(h, "keyboard-composer");
  await h.setViewportSize({ width: 390, height: 844 });
  await expect(times.getByRole("row").first().getByRole("button")).toHaveCount(3);
  await expect(entry(times)).toBeFocused();
  await key("Home");
  await key("ArrowDown");
  await expect(button(h, "9:30am")).toBeFocused();
  await key("ArrowRight");
  await expect(button(h, "10:00am")).toBeFocused();
  await h.setViewportSize({ width: 1440, height: 900 });
  await expect(times.getByRole("row").first().getByRole("button")).toHaveCount(1);
  const make = await h.request.post(url + "/api/v2/event-types", {
    headers: { "x-anveio-workspace": "local" },
    data: { title: "Keyboard test", windowDays: 366, lengthInMinutes: 30, slotInterval: 30 },
  });
  expect(make.status()).toBe(201);
  const { data } = await make.json();
  const d = new Date(Date.now() + 187 * 86400000);
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
  const friday = d.toISOString().slice(0, 10);
  const monday = day(friday, 3);
  const p = await visit(1280, 840, "America/Los_Angeles", "light");
  try {
    await p.addInitScript(() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        const response = await original(...args);
        const u = new URL(response.url);
        if (
          window.waitForTimes &&
          u.pathname.endsWith("/slots") &&
          u.searchParams.has("displayFrom")
        ) {
          await window.waitForTimes;
        }
        return response;
      };
    });
    await p.goto(url + "/p/anveio/" + data.slug + "?timeZone=America%2FLos_Angeles&date=" + friday);
    const guestDates = p.locator(".av-grid");
    await expect(p.locator(".av-slot").first()).toBeVisible();
    await expect(keyed(guestDates, friday)).toHaveAttribute("aria-pressed", "true");
    await p.evaluate(() => {
      window.waitForTimes = new Promise((r) => {
        window.resumeTimes = r;
      });
    });
    await entry(guestDates).focus();
    await p.keyboard.press("ArrowRight");
    await expect(keyed(guestDates, monday)).toBeFocused();
    await p.keyboard.press("Enter");
    await expect(p.locator(".av-time-list .av-loading")).toBeVisible();
    await expect(keyed(guestDates, monday)).toBeFocused();
    await p.evaluate(() => window.resumeTimes());
    await expect(p.locator(".av-slot").first()).toBeVisible();
    await expect(keyed(guestDates, monday)).toBeFocused();
    await expect(keyed(guestDates, monday)).toHaveAttribute("aria-pressed", "true");
    await shot(p, "keyboard-guest");
    const list = entry(p.locator(".av-time-list .av-scroll"));
    await expect(list).toHaveCount(1);
    await list.focus();
    await p.keyboard.press("End");
    await expect(p.locator(".av-slot").last()).toBeFocused();
    await expect(list).toBeFocused();
    await expect(list).toHaveCount(1);
    await p.keyboard.press("Enter");
    await expect(label(p, "Your name *")).toBeVisible();
    await button(p, "Back").click();
  } finally {
    await p.context().close();
  }
  console.log(
    "Passed date and time keyboard movement, responsive columns and retained focus while loading availability.",
  );
}
