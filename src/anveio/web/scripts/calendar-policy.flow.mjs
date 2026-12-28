import { expect } from "@playwright/test";
export async function policyFlow({ url, hostPage, guest, button, label, shot }) {
  const host = hostPage;
  await host.goto(url + "/links");
  await button(host, "New link").click();
  await label(host, "Title").fill("Follow-up consultation");
  await button(host, "Continue").click();
  await button(host, "Reschedule & cancel").click();
  await host.getByRole("spinbutton", { name: /Rescheduling cutoff/ }).fill("180");
  await host.getByRole("switch", { name: /Allow rebooking after/ }).check();
  await host.getByRole("combobox", { name: "Require a cancellation reason" }).selectOption("both");
  await shot(host, "change-settings");
  await button(host, "Create link").click();
  await expect(host.getByRole("link", { name: "Follow-up consultation", exact: true })).toBeVisible(
    { timeout: 20000 },
  );
  const page = url + "/p/anveio/follow-up-consultation";
  await guest.goto(page);
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Robin");
  await label(guest, "Email address *").fill("robin@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByText(/Reschedule by|rescheduling cutoff has passed/)).toBeVisible({
    timeout: 20000,
  });
  const old = guest.url();
  await button(guest, "Cancel booking").click();
  await expect(button(guest, "Yes, cancel")).toBeDisabled();
  await guest.getByRole("textbox", { name: /Reason/ }).fill("   ");
  await expect(button(guest, "Yes, cancel")).toBeDisabled();
  await guest.getByRole("textbox", { name: /Reason/ }).fill("Travel schedule changed");
  await shot(guest, "cancellation-reason");
  await button(guest, "Yes, cancel").click();
  await guest.getByRole("link", { name: "Book a new time" }).click();
  await expect(guest).toHaveURL(page);
  await expect(guest.locator(".av-slot").first()).toBeVisible({ timeout: 20000 });
  await guest.goto(old);
  await expect(guest.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
  console.log(
    "Passed booking policy editor, reason validation and rebooking without changing the original receipt.",
  );
}
