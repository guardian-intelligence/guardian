import { expect } from "@playwright/test";
export async function seatsFlow({ url, button, label, shot, hostPage, guest, other }) {
  const page = hostPage;
  await page.goto(url + "/links");
  await button(page, "New link").click();
  await label(page, "Title").fill("Product workshop");
  await button(page, "Continue").click();
  await button(page, "Seats").click();
  await page.getByRole("switch", { name: /Offer seats/ }).check();
  await label(page, "Seats per time").fill("3");
  await page.getByRole("switch", { name: /Share attendee names/ }).check();
  await shot(page, "seats-editor");
  await button(page, "Confirmation").click();
  await page.getByRole("switch", { name: /Require approval/ }).check();
  await button(page, "Create link").click();
  await expect(page.getByRole("link", { name: "Product workshop", exact: true })).toBeVisible({
    timeout: 20000,
  });
  for (const [visitor, name, left] of [
    [guest, "Ari", 3],
    [other, "Remy", 2],
  ]) {
    await visitor.goto(url + "/p/anveio/product-workshop");
    const first = visitor.locator(".av-slot").first();
    await expect(first).toContainText(left + " left", { timeout: 20000 });
    if (left === 3) await shot(visitor, "seat-times");
    await first.click();
    await expect(button(visitor, "Add guests")).toHaveCount(0);
    await expect(visitor.getByText(/Other confirmed guests will see your name/)).toBeVisible();
    await label(visitor, "Your name *").fill(name);
    await label(visitor, "Email address *").fill(name.toLowerCase() + "@example.test");
    await button(visitor, "Request booking").click();
    await expect(visitor.getByText("Your request is pending")).toBeVisible({ timeout: 15000 });
  }
  await page.goto(url + "/bookings");
  await page.getByText(/Product workshop · Ari/).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("2 / 3 occupied")).toBeVisible();
  await button(dialog, "Select pending").click();
  await expect(
    dialog.getByRole("checkbox", { name: "Select seat for remy@example.test" }),
  ).toBeChecked();
  await shot(page, "seat-review");
  await button(dialog, "Confirm selected").click();
  await expect(dialog.getByText(/2 confirmed/)).toBeVisible({ timeout: 15000 });
  await guest.reload();
  await expect(guest.getByText("Also attending · Remy")).toBeVisible();
  await expect(guest.locator("body")).not.toContainText("remy@example.test");
  await shot(guest, "seat-guest");
  await dialog.getByRole("checkbox", { name: "Select seat for remy@example.test" }).check();
  await button(dialog, "Decline selected").click();
  await label(dialog, "Reason for declining").fill("Assigned to a different workshop");
  await button(dialog, "Decline 1 seat").click();
  await expect(dialog.getByText("1 / 3 occupied")).toBeVisible({ timeout: 15000 });
  await guest.reload();
  await other.reload();
  await expect(other.getByText("Request declined")).toBeVisible();
  await expect(guest.getByText("You’re booked")).toBeVisible();
  await expect(guest.getByText(/Also attending/)).toHaveCount(0);
  console.log(
    "Passed seat setup, live counts, shared approval, private receipts and a single confirmed seat decline.",
  );
}
