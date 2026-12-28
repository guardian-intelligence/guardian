import { expect } from "@playwright/test";
export async function offerFlow({ hostPage, guest, url, button, label, shot }) {
  await hostPage.goto(url);
  await label(hostPage, "Meeting title").fill("Reserved introduction");
  await expect(hostPage.getByRole("switch", { name: "Hold these times" })).toBeChecked();
  await button(hostPage, "8:00pm").click();
  await label(hostPage, "Custom time").fill("21:25");
  await button(hostPage, "Add custom time").click();
  await button(hostPage, "Create link").click();
  const link = await label(hostPage, "Invitation link").inputValue();
  await hostPage.goto(url);
  await expect(button(hostPage, "8:00pm")).toBeDisabled();
  await hostPage.goto(url + "/bookings");
  await hostPage.getByText(/Open one-off invites/).click();
  const invite = hostPage.getByRole("region", { name: "Reserved introduction invite" });
  await expect(invite.getByText("Times reserved")).toBeVisible();
  await button(invite, "Release holds").click();
  await shot(hostPage, "held-options");
  await button(invite, "Keep reserved").click();
  await guest.goto(url + "/bookings");
  await guest.getByText(/Open one-off invites/).click();
  const mobile = guest.getByRole("region", { name: "Reserved introduction invite" });
  await button(mobile, "Release holds").click();
  await shot(guest, "held-options-mobile");
  await button(mobile, "Release times").click();
  await expect(mobile.getByText("Shared availability")).toBeVisible();
  await hostPage.goto(url);
  await expect(button(hostPage, "8:00pm")).toBeEnabled();
  await guest.goto(link);
  await expect(guest.locator(".av-slot")).toHaveCount(2);
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Bea");
  await label(guest, "Email address *").fill("bea@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByText("You’re booked", { exact: true })).toBeVisible();
  await hostPage.goto(url + "/bookings");
  await expect(hostPage.getByText(/Reserved introduction · Bea/)).toBeVisible();
  await expect(invite).toHaveCount(0);
  console.log(
    "Passed default holds, cross-link conflict, mobile release and booking from the original URL.",
  );
}
