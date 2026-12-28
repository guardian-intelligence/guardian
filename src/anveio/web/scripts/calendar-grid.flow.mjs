import { expect } from "@playwright/test";
import { fold, foldLabel } from "./calendar-transitions.mjs";
export async function gridFlow({ url, button, label, shot, hostPage, guest }) {
  const page = hostPage;
  const post = async (path, data) => {
    const res = await page.request.post(url + "/api/v2/" + path, {
      headers: { "x-anveio-workspace": "local" },
      data,
    });
    const json = await res.json();
    expect(res.ok(), JSON.stringify(json)).toBeTruthy();
    return json.data;
  };
  const made = [];
  for (const [i, h] of ["08:30", "09:30", "17:00"].entries()) {
    const start = fold + "T" + h + ":00Z";
    const e = await post("invites", {
      title: "Planning " + (i + 1),
      lengthInMinutes: 30,
      timeZone: "America/Los_Angeles",
      options: [start],
    });
    made.push(e);
    const booked = await post("bookings", {
      eventTypeId: e.id,
      start,
      attendee: { email: "planner@example.test", name: "Jules", timeZone: "Europe/Oslo" },
    });
    if (i === 2) await post("bookings/" + booked.uid + "/cancel", {});
  }
  await page.goto(url + "/bookings");
  await label(page, "Search bookings").fill("Jules");
  await button(page, "Calendar view").click();
  const jump = label(page, "Go to date");
  await jump.fill(fold);
  const plan = (host, n) =>
    host.getByRole("button", { name: new RegExp("Planning " + n + " · Jules") });
  await expect(plan(page, 1)).toBeVisible({ timeout: 20000 });
  await expect(plan(page, 2)).toBeInViewport();
  await expect(plan(page, 3)).toHaveCount(0);
  const y = async (n) => (await plan(page, n).boundingBox()).y;
  expect((await y(2)) - (await y(1))).toBeGreaterThan(55);
  await expect(page.locator(".av-ruler")).toContainText("1am");
  await expect(page.locator(".av-ruler")).toContainText("1pm");
  await shot(page, "bookings-week");
  await plan(page, 2).click();
  await expect(page.getByRole("dialog")).toContainText("Europe/Oslo");
  await button(page.getByRole("dialog"), "Close").click();
  await page.getByRole("checkbox", { name: "Include canceled and declined" }).check();
  await expect(plan(page, 3)).toBeVisible();
  await plan(page, 3).hover();
  const foreground = await page.locator(".av-admin").evaluate((el) => getComputedStyle(el).color);
  await expect(plan(page, 3)).toHaveCSS("color", foreground);
  await shot(page, "calendar-cancelled-hover");
  await label(page, "Calendar link").selectOption(made[0].id);
  await expect(plan(page, 2)).toHaveCount(0);
  await button(page, "List view").click();
  await expect(label(page, "Search bookings")).toHaveValue("Jules");
  await button(page, "Calendar view").click();
  await page.reload();
  await expect(label(page, "Calendar link")).toHaveValue(made[0].id);
  await label(page, "Calendar link").selectOption("");
  await button(page, "Month").click();
  await expect(plan(page, 2)).toBeVisible();
  await shot(page, "bookings-month");
  await button(page, "Next period").click();
  await expect(plan(page, 1)).toHaveCount(0);
  await button(page, "Previous period").click();
  await expect(plan(page, 1)).toBeVisible();
  await guest.goto(page.url());
  await expect(
    guest.getByRole("button", { name: new RegExp("Show .* bookings on " + foldLabel + "$") }),
  ).toBeVisible();
  await shot(guest, "bookings-phone-month");
  await guest
    .getByRole("button", { name: new RegExp("Show .* bookings on " + foldLabel + "$") })
    .click();
  await expect(button(guest, "Day")).toHaveAttribute("aria-pressed", "true");
  await expect(plan(guest, 1)).toBeVisible();
  await shot(guest, "bookings-phone-day");
  await button(guest, "Week").click();
  await shot(guest, "bookings-phone-week");
  await button(page, "List view").click();
  await expect(label(page, "Search bookings")).toHaveValue("");
  console.log(
    "Passed organizer calendar, repeated hour positions, week, month and day, link and cancellation filters and list restoration.",
  );
}
