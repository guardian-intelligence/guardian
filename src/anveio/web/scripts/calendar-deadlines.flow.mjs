import { expect } from "@playwright/test";
import { gap, fold } from "./calendar-transitions.mjs";
export async function deadlinesFlow({ guest, other, url, button, label, shot }) {
  const size = guest.viewportSize();
  await guest.setViewportSize({ width: 320, height: 640 });
  await guest.goto(url);
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(
    Date.now(),
  );
  const tomorrow = new Date(Date.parse(local + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
  await label(guest, "Meeting title").fill("Short introduction");
  await label(guest, "Duration").selectOption("custom");
  await label(guest, "Duration in minutes").fill("18");
  await button(guest, "7:30pm").click();
  await guest.getByText("More options", { exact: true }).click();
  const expires = guest.getByRole("combobox", { name: "Link expires" });
  await expires.selectOption("1");
  await expect(expires).toHaveValue("1");
  await expires.selectOption("custom");
  const input = label(guest, "Accept until");
  await input.fill(gap + "T02:30");
  await expect(guest.getByText(/missing in the selected/)).toBeVisible();
  await expect(button(guest, "Create link")).toBeDisabled();
  await input.fill(fold + "T01:30");
  const occurrence = guest.getByRole("combobox", { name: "Which occurrence?" });
  await expect(occurrence.locator("option")).toHaveCount(3);
  await occurrence.selectOption({ index: 2 });
  await input.fill(tomorrow + "T17:00");
  await expect(occurrence).toHaveCount(0);
  await shot(guest, "invite-mobile-editor");
  await button(guest, "Create link").click();
  const value = await label(guest, "Invitation link").inputValue();
  await expect(guest.locator(".av-result > small").filter({ hasText: /Accept by/ })).toContainText(
    "5:00pm",
  );
  await guest.setViewportSize(size);
  await other.goto(value);
  await expect(other.getByText(/Accept by/)).toBeVisible();
  await expect(other.getByText("18 min")).toBeVisible();
  const pending = other.waitForResponse(
    (r) => r.url().endsWith("/slots/reservations") && r.request().method() === "POST",
  );
  await other.locator(".av-slot").first().click();
  const { data: hold } = await (await pending).json();
  await label(other, "Your name *").fill("Still here");
  // Release the test hold, then advance only this isolated page's clock.
  const response = await other.request.delete(url + "/api/v2/slots/reservations/" + hold.uid);
  expect(response.ok()).toBe(true);
  await other.clock.setFixedTime(new Date(Date.parse(hold.expiresAt) + 500));
  await expect(button(other, "Confirm")).toBeDisabled();
  await other.clock.setFixedTime(new Date());
  await button(other, "Check time again").click();
  await expect(label(other, "Your name *")).toHaveValue("Still here");
  await expect(button(other, "Confirm")).toBeEnabled();
  await button(other, "Back").click();
  await expect(other.locator(".av-slot")).toHaveCount(1);
  console.log(
    "Passed narrow organizer, DST expiry choices, guest deadline and in-place hold recovery.",
  );
}
