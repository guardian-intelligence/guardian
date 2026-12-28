import { gap, fold } from "./calendar-transitions.mjs";
import { expect } from "@playwright/test";
export async function weekPickFlow({ hostPage, guest, url, button, label, visit, shot }) {
  const page = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const t = new Date(Date.now() + 413 * 86400000);
  while (t.getUTCDay() !== 3) t.setUTCDate(t.getUTCDate() + 1);
  const day = (n) => new Date(t.getTime() + n * 86400000).toISOString().slice(0, 10);
  const at = (n, hhmm) => Date.parse(day(n) + "T" + hhmm + ":00Z");
  const addBusy = async (n, hh, until) => {
    const r = await page.request.post(api + "busy", {
      headers,
      data: {
        title: "Strategy call",
        start: new Date(at(n, hh)).toISOString(),
        end: new Date(at(n, until)).toISOString(),
      },
    });
    expect(r.ok()).toBeTruthy();
  };
  const dialog = (p) => p.getByRole("dialog", { name: "Pick times from a week" });
  const cell = (root, t) => root.locator('button[data-time="' + t + '"]');
  const a = at(0, "20:30"),
    b = at(1, "20:30"),
    c = at(6, "16:15");
  const calendar = url + "/bookings?view=calendar&span=Week&date=" + day(0);
  await addBusy(0, "18:00", "19:00");
  await page.goto(calendar);
  const column = page.locator('[data-grid-day="' + day(0) + '"]');
  const busy = column.locator("button[data-busy]").filter({ hasText: "Strategy call" });
  await expect(busy).toBeInViewport({ timeout: 15000 });
  const event = await busy.boundingBox();
  const rect = await column.boundingBox();
  const point = [event.x + event.width * 0.5, event.y + (rect.height / 24) * 2.7];
  await page.mouse.move(...point);
  await expect(column.locator(".av-offer-space span")).toBeVisible();
  await page.mouse.click(...point);
  const sheet = dialog(page);
  await expect(sheet).toBeVisible({ timeout: 15000 });
  expect(new URL(page.url()).search).toBe("");
  await expect(cell(sheet, a)).toHaveAttribute("aria-pressed", "true");
  await expect(cell(sheet, at(0, "18:00"))).toHaveAttribute("aria-disabled", "true");
  await expect(sheet.getByText("Strategy call")).toHaveCount(0);
  await cell(sheet, a).focus();
  await page.keyboard.press("ArrowRight");
  await expect(cell(sheet, b)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(button(sheet, "Use 2 times")).toBeEnabled();
  await shot(page, "week-options");
  await button(sheet, "Next week").click();
  await sheet.getByRole("combobox", { name: "Show starts every" }).selectOption("15");
  await cell(sheet, c).click();
  await expect(button(sheet, "Use 3 times")).toBeEnabled();
  await expect(cell(sheet, at(6, "16:30"))).toHaveAttribute("aria-disabled", "true");
  // Conflicts can arrive while a pick is outside the visible week.
  await addBusy(1, "20:00", "21:30");
  await button(sheet, "Recheck times").click();
  await expect(button(sheet, "Use 3 times")).toBeDisabled();
  await expect(sheet.getByRole("alert")).toContainText("blocked time");
  await sheet.locator(".av-chip[data-conflict]").click();
  await expect(button(sheet, "Use 2 times")).toBeEnabled();
  await button(sheet, "Use 2 times").click();
  await expect(page.locator(".av-choices .av-chip")).toHaveCount(2);
  await label(page, "Meeting title").fill("Budget check-in");
  await button(page, "Week view").click();
  await expect(dialog(page).getByRole("status").filter({ hasText: "2 of 3" })).toBeVisible();
  await button(sheet, "Close").click();
  await expect(page.locator(".av-choices .av-chip")).toHaveCount(2);
  await button(page, "Create link").click();
  const invite = await label(page, "Invitation link").inputValue();
  await guest.goto(invite);
  await expect(guest.locator(".av-slot")).toHaveCount(2);
  await guest.locator(".av-slot").last().click();
  await label(guest, "Your name *").fill("Sam Guest");
  await label(guest, "Email address *").fill("week@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  const receipt = guest.url().split("#")[1];
  const accepted = await page.request.get(api + "guest", {
    headers: { "x-anveio-booking": receipt },
  });
  expect(Date.parse((await accepted.json()).data.start)).toBe(c);
  const phone = await visit(375, 812, "America/Los_Angeles", "light", true);
  try {
    await phone.goto(url);
    await button(phone, "Week view").tap();
    const mobile = dialog(phone);
    await label(mobile, "Week containing").fill(day(0));
    await cell(mobile, at(0, "17:30")).tap();
    await cell(mobile, at(0, "19:00")).tap();
    await expect(button(mobile, "Use 2 times")).toBeInViewport({ ratio: 1 });
    await shot(phone, "phone-week-options");
    await button(mobile, "Use 2 times").tap();
    await expect(button(phone, "Create link")).toBeEnabled();
    await button(phone, "Week view").tap();
    await label(mobile, "Week containing").fill(fold);
    const first = Date.parse(fold + "T08:30:00Z"),
      second = first + 3600000;
    await expect(cell(mobile, first)).toBeVisible();
    const name1 = await cell(mobile, first).getAttribute("aria-label");
    const name2 = await cell(mobile, second).getAttribute("aria-label");
    expect(name1).not.toBe(name2);
    await label(mobile, "Week containing").fill(gap);
    await expect(mobile.locator("td.av-week-gap").first()).toBeVisible();
    await mobile.locator(".av-chip").first().tap();
    await mobile.locator(".av-chip").first().tap();
    await button(mobile, "Clear times").tap();
    await expect(button(phone, "Create link")).toBeDisabled();
    await phone.goto(calendar);
    await button(phone, "Offer times").tap();
    await expect(label(dialog(phone), "Week containing")).toHaveValue(day(0));
    await button(dialog(phone), "Close").tap();
    await expect(button(phone, "Create link")).toBeDisabled();
  } finally {
    await phone.context().close();
  }
}
