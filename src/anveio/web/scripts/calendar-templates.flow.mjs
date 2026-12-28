import { expect } from "@playwright/test";
export async function templatesFlow({ url, hostPage, guest, button, label, shot }) {
  const h = hostPage;
  await h.goto(url + "/settings");
  await h.getByText("Default calendar descriptions").click();
  await h.getByRole("switch", { name: "Guest default template" }).check();
  await label(h, "Guest description").fill("Welcome {Scheduler first name} · {Link title}");
  await button(h, "Save default descriptions").click();
  await expect(button(h, "Saved")).toBeVisible({ timeout: 20000 });
  await h.goto(url + "/links");
  await button(h, "New link").click();
  await label(h, "Title").fill("Preparation call");
  await button(h, "Continue").click();
  await label(h, "Location").fill("Meeting room");
  await h.getByRole("combobox", { name: "Add to calendar" }).selectOption("anveio");
  await button(h, "Confirmation").click();
  await button(h, "Edit title").click();
  const modal = h.getByRole("dialog");
  await label(modal, "Title template").fill("Session with ");
  await button(modal, "Scheduler first name").click();
  await expect(modal.getByText("Session with Alex")).toBeVisible();
  await shot(h, "calendar-name");
  await button(modal, "Apply title").click();
  await button(h, "Privacy").click();
  await h.getByRole("switch", { name: /Private host notes/ }).check();
  await label(h, "Private note template").fill("Check roster for {Attendee name}");
  await h.getByRole("textbox", { name: /Default guests/ }).fill("staff@example.test");
  await shot(h, "calendar-privacy");
  await button(h, "Create link").click();
  await expect(h.getByRole("link", { name: "Preparation call", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await guest.goto(url + "/p/anveio/preparation-call");
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Jules Green");
  await label(guest, "Email address *").fill("jules@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByText("Session with Jules")).toBeVisible({ timeout: 20000 });
  await expect(guest.getByText("Meeting room")).toBeVisible();
  await expect(guest.locator("main")).not.toContainText("staff@example.test");
  const guestIcs = await guest.getByRole("link", { name: "Calendar file" }).getAttribute("href");
  expect(decodeURIComponent(guestIcs)).toContain("Welcome Jules · Preparation call");
  expect(decodeURIComponent(guestIcs)).not.toContain("Check roster");
  await shot(guest, "calendar-receipt-mobile");
  await h.goto(url + "/bookings");
  await h.getByText("Preparation call · Jules Green").click();
  await expect(modal.getByText("Check roster for Jules Green")).toBeVisible();
  const hostIcs = await modal.getByRole("link", { name: "Calendar file" }).getAttribute("href");
  expect(decodeURIComponent(hostIcs)).toContain("Check roster for Jules Green");
  await shot(h, "calendar-private-note");
  const compose = modal.locator(".av-calendar-compose");
  await compose.locator("summary").click();
  const privacy = compose.getByRole("switch", { name: "Include meeting title and location" });
  const external = async (full = false) => {
    const menu = await compose.getByRole("link").all();
    expect(menu).toHaveLength(3);
    for (const [index, link] of menu.entries()) {
      await expect(link).toHaveAttribute("rel", "noreferrer");
      const href = new URL(await link.getAttribute("href"));
      expect(href.hostname).toBe(
        ["calendar.google.com", "outlook.live.com", "outlook.office.com"][index],
      );
      const params = href.searchParams;
      expect(params.get(index ? "subject" : "text")).toBe(full ? "Preparation call" : "Busy");
      expect(params.get("location")).toBe(full ? "Meeting room" : "");
      expect(params.get(index ? "body" : "details")).toBe("");
      expect(decodeURIComponent(href.toString())).not.toMatch(
        /Jules|example.test|Check roster|booking#|attendees|emails|guests/i,
      );
    }
  };
  await external();
  await privacy.check();
  await external(true);
  await shot(h, "calendar-compose");
  await compose.locator("summary").click();
  await compose.locator("summary").click();
  await external();
  console.log(
    "Passed workspace description inheritance, custom title, default guests and separate calendar note exports.",
  );
}
