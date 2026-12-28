import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
export async function statusFlow({ output, hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  await h.goto(url);
  const title = "Check a single private choice";
  await label(h, "Meeting title").fill(title);
  const grid = h.locator(".av-time-list .av-scroll");
  await expect(grid).toHaveAttribute("aria-busy", "false");
  for (let n = 0; n < 5; n++) {
    await button(h, "Next month").click();
    await expect(grid).toHaveAttribute("aria-busy", "false");
  }
  await button(h, "10:00am").click();
  await button(h, "1:30pm").click();
  await button(h, "Create link").click();
  const link = await label(h, "Invitation link").inputValue();
  const status = link.replace("/i/", "/invitation/");
  expect(h.url()).toBe(status);
  await h.reload();
  await expect(label(h, "Invitation link")).toHaveValue(link);
  await button(h, "Time zone, America/Los_Angeles").click();
  await label(h, "Search time zones").fill("New York");
  await button(h, "America/New York").click();
  await expect(h.getByText(/Your time/)).toHaveCount(2);
  await h.getByText("Copy time options for email", { exact: true }).click();
  const choices = h.locator(".av-email-card .av-actions a");
  await expect(choices).toHaveCount(2);
  expect(new URL(await choices.first().getAttribute("href")).searchParams.get("timeZone")).toBe(
    "America/New_York",
  );
  const downloaded = h.waitForEvent("download");
  await button(h, "Download draft (.eml)").click();
  const attachment = await downloaded;
  expect(attachment.suggestedFilename()).toBe("anveio-time-options.eml");
  const eml = output + "/sample-unsent.eml";
  await attachment.saveAs(eml);
  const body = await readFile(eml, "utf8");
  expect(body).toContain("X-Unsent: 1");
  const [plain, html] = body
    .split("Content-Transfer-Encoding: base64\r\n\r\n")
    .slice(1)
    .map((part) => Buffer.from(part.split("\r\n--")[0], "base64").toString("utf8"));
  expect(plain).toContain(link + "?");
  expect(plain).toContain("America/New York");
  expect(html).toContain("See all proposed times");
  expect(plain + html).not.toMatch(/\/invitation\/|booking#|mailto:|\/booking\b/);
  await shot(h, "invite-zone");
  await guest.goto(link);
  await guest.locator(".av-slot").last().click();
  await expect(label(guest, "Your name *")).toBeVisible();
  await button(h, "Check status").click();
  await expect(choices).toHaveCount(1);
  await expect(h.getByText(/holding a time while/)).toBeVisible();
  await shot(h, "invite-hold");
  await label(guest, "Your name *").fill("Jordan");
  await label(guest, "Email address *").fill("jordan@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  await h.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(h.getByRole("heading", { name: "Meeting confirmed" })).toBeVisible();
  await expect(h.getByText("Jordan", { exact: true })).toBeVisible();
  const compose = h.locator(".av-calendar-compose");
  await compose.locator("summary").click();
  const busy = new URL(await compose.getByRole("link", { name: "Google" }).getAttribute("href"));
  expect(busy.searchParams.get("text")).toBe("Busy");
  expect(busy.searchParams.get("dates")).toMatch(/^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);
  expect(busy.href).not.toMatch(/Jordan|example.test|private|invitation|booking/);
  await compose.locator("summary").click();
  await expect(label(h, "Invitation link")).toHaveCount(0);
  await expect(h.locator(".av-invitation")).toContainText("1:30pm");
  await expect(h.locator(".av-guest-time")).toContainText("America/New York");
  await expect(h.locator(".av-guest-time")).toContainText("4:30pm");
  await shot(h, "invite-accepted");
  await h.getByRole("link", { name: "View booking" }).click();
  await expect(h.getByRole("dialog")).toContainText("jordan@example.test");
  await guest.goto(url + "/links");
  await guest
    .locator(".av-item")
    .filter({ hasText: title })
    .getByRole("link", { name: "View status" })
    .click();
  await expect(guest.getByRole("heading", { name: "Meeting confirmed" })).toBeVisible();
  await expect(guest.locator(".av-guest-time")).toContainText("America/New York");
  await shot(guest, "invite-accepted-phone");
  console.log(
    "Passed private status reload, guest zone, hold, acceptance, booking and mobile review.",
  );
}
