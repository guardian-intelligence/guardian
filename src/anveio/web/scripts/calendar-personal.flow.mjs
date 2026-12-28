import { expect } from "@playwright/test";
export async function personalFlow({ hostPage, guest, url, button, label, shot }) {
  await hostPage.goto(url);
  const nav = hostPage.getByRole("navigation", { name: "Calendar navigation" });
  await expect(nav.getByRole("link")).toHaveText([
    "Home",
    "Links",
    "Bookings",
    "Availability",
    "Calendars",
    "Contacts",
    "Insights",
  ]);
  await expect(button(hostPage, "Create link")).toBeDisabled();
  await nav.getByRole("link", { name: "Links", exact: true }).click();
  await button(hostPage, "New link").click();
  const form = hostPage.getByRole("dialog");
  await expect(form.getByText(/Round robin|Collective|Scheduling team/)).toHaveCount(0);
  await label(form, "Title").fill("Consultation");
  await shot(hostPage, "personal-new");
  await button(form, "Continue").click();
  await expect(label(hostPage, "Meeting type")).toHaveCount(0);
  await expect(hostPage.getByText(/Discover|Saved services/)).toHaveCount(0);
  await guest.goto(url);
  const menu = button(guest, "Show navigation");
  await menu.click();
  await expect(button(guest, "Hide navigation")).toBeFocused();
  await guest.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await guest.keyboard.press("Enter");
  await expect(guest.getByRole("dialog", { name: "Organizer sidebar" })).toBeVisible();
  const background = guest.locator(".av-main");
  await expect(background).toHaveJSProperty("inert", true);
  await background
    .locator("button:enabled")
    .first()
    .evaluate((el) => el.focus());
  await expect(button(guest, "Hide navigation")).toBeFocused();
  await expect(
    guest
      .getByRole("navigation", { name: "Calendar navigation" })
      .getByRole("link", { name: "Teams" }),
  ).toHaveCount(0);
  await shot(guest, "personal-menu");
  await guest.getByRole("link", { name: "Calendars", exact: true }).click();
  await expect(guest.getByRole("heading", { name: "Calendars", exact: true })).toBeVisible();
  console.log("Passed the owner sidebar, mobile calendar access and single-host link form.");
}
