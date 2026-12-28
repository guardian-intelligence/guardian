import { expect } from "@playwright/test";
export async function proposalFlow({
  url,
  button,
  label,
  shot,
  hostPage,
  guest,
  other,
  expectGuestTools,
}) {
  const page = hostPage;
  // Compare the same three slots in two different browser zones. Avoid
  // today's partial business hours and the other flows' earlier bookings.
  const from = new Date(Date.now() + 18 * 86400000).toISOString().slice(0, 10);
  const slug = url + "/p/anveio/propose-a-time?timeZone=America%2FLos_Angeles&from=" + from;
  await page.goto(url + "/links");
  await button(page, "New link").click();
  await label(page, "Title").fill("Propose a time");
  await button(page, "Continue").click();
  await button(page, "Confirmation").click();
  await page.getByRole("switch", { name: /Let attendees propose/ }).check();
  await page.getByRole("combobox", { name: "Number of times" }).selectOption("2");
  await shot(page, "proposal-setting");
  await button(page, "Create link").click();
  await expect(page.getByRole("link", { name: "Propose a time", exact: true })).toBeVisible({
    timeout: 25000,
  });

  async function submit(visitor, name) {
    await visitor.goto(slug);
    const slots = visitor.locator(".av-slot");
    await expect(slots.first()).toBeVisible({ timeout: 25000 });
    if (visitor === guest) {
      await expectGuestTools();
      const response = await guest.evaluate(async () =>
        window.readCalendarTool("get_event_details"),
      );
      expect(response.proposalCount).toBe(2);
    }
    await slots.first().click();
    await expect(slots.first()).toHaveAttribute("aria-pressed", "true");
    await expect(button(visitor, "Continue")).toBeDisabled();
    await slots.nth(1).click();
    await expect(slots.nth(2)).toBeDisabled();
    await shot(visitor, "proposal-choose-" + name);
    await visitor
      .getByRole("button", { name: /^Remove / })
      .first()
      .click();
    await expect(slots.first()).toBeEnabled();
    await slots.first().click();
    await button(visitor, "Continue").click();
    await button(visitor, "Back").click();
    await expect(button(visitor, "Continue")).toBeEnabled();
    await button(visitor, "Continue").click();
    await label(visitor, "Your name *").fill(name);
    await label(visitor, "Email address *").fill(name.toLowerCase() + "@example.test");
    await button(visitor, "Submit proposal").click();
    await expect(visitor.getByRole("heading", { name: "Waiting for the organizer" })).toBeVisible({
      timeout: 25000,
    });
    expect(visitor.url()).toContain("/calendar/proposal#");
  }
  await submit(guest, "Noor");
  await shot(guest, "proposal-guest");
  await submit(other, "Sasha");
  await page.goto(url + "/bookings");
  const modal = page.getByRole("dialog");
  await expect(page.getByRole("button", { name: /Propose a time · Noor/ })).toBeVisible();
  await page.getByRole("button", { name: /^Booking activity/ }).click();
  await modal
    .getByRole("article")
    .filter({ hasText: "Propose a time · Noor" })
    .getByRole("link", { name: "Review proposal" })
    .click();
  await expect(modal.getByText("Noor", { exact: true })).toBeVisible();
  await expect(button(modal, "Confirm time")).toBeDisabled();
  await modal.locator(".av-slot").last().click();
  await shot(page, "proposal-review");
  await button(modal, "Confirm time").click();
  await expect(modal.getByText(/Hosted by/)).toBeVisible({ timeout: 20000 });
  await button(guest, "Check status").click();
  await guest.getByRole("link", { name: "View booking" }).click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible({
    timeout: 20000,
  });
  await page.reload();
  await page.getByRole("button", { name: /Propose a time · Sasha/ }).click();
  await expect(modal.locator(".av-slot:disabled")).toHaveCount(1);
  await button(modal, "Decline").click();
  await label(modal, "Reason for declining").fill("Meet next week instead");
  await button(modal, "Decline proposal").click();
  await expect(modal).toHaveCount(0);
  await other.reload();
  await expect(other.getByText("Meet next week instead")).toBeVisible({ timeout: 20000 });
  console.log(
    "Passed exact-count guest proposals, removal, Back, confirmation, conflicting choices, rejection and private status.",
  );
}
