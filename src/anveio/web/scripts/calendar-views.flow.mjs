import { expect } from "@playwright/test";
export async function viewsFlow({ hostPage, other, url, button, label, shot }) {
  const page = hostPage;
  await page.goto(url + "/bookings");
  await button(page, "Filters").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Pending bookings this week").fill("Pending bookings");
  await button(dialog, "Interpret filter").click();
  await expect(button(dialog, "pending")).toBeVisible();
  await button(dialog, "Apply filters").click();
  await expect(page.getByText(/Office hours · Routed Guest/)).toBeVisible();
  await expect(page.getByText(/Office hours · Second Guest/)).toHaveCount(0);
  await label(page, "Search bookings").fill("Routed");
  await button(page, "Save view").click();
  await label(dialog, "View name").fill("Needs review");
  await dialog.getByRole("switch", { name: "Open by default" }).check();
  await button(dialog, "Save").click();
  await expect(label(page, "Saved views")).toContainText("★ Needs review");
  await page.reload();
  await expect(label(page, "Search bookings")).toHaveValue("Routed");
  await expect(page.getByText(/Office hours · Routed Guest/)).toBeVisible();
  await shot(page, "bookings-views");
  await button(page, "Reset filters").click();
  await label(page, "Search bookings").fill("Second");
  await button(page, "Filter link").click();
  const link = await label(dialog, "Filter link").inputValue();
  expect(link).toMatch(/bookings#filters=[0-9a-f-]+$/);
  await other.goto(link);
  await expect(label(other, "Search bookings")).toHaveValue("Second");
  await expect(other.getByText(/Office hours · Second Guest/)).toBeVisible();
  await button(dialog, "Close").click();
  await page.reload();
  await button(page, "Edit view").click();
  await button(dialog, "Delete").click();
  await button(dialog, "Confirm delete").click();
  await expect(label(page, "Saved views")).not.toContainText("Needs review");
  await page.reload();
  await expect(label(page, "Search bookings")).toHaveValue("");
  await expect(page.getByText(/Office hours · Second Guest/)).toBeVisible();
  await expect(page.getByText(/Office hours · Routed Guest/)).toBeVisible();
  console.log(
    "Passed named view, stored default, manual filter link, another browser context, and deletion.",
  );
}
