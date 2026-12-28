import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
export async function connectionsFlow({ hostPage, guest, url, button, label, shot }) {
  const page = hostPage;
  const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(
    Date.now(),
  );
  const day = new Date(Date.parse(localDate + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
  const content = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:opaque-private-identifier",
    "DTSTART;TZID=America/Los_Angeles:" + day.replaceAll("-", "") + "T150000",
    "DURATION:PT1H",
    "SUMMARY:Hidden subject",
    "ATTENDEE:mailto:private@example.test",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const upload = async (file) =>
    label(page, "iCalendar file").setInputFiles({
      name: "test.ics",
      mimeType: "text/calendar",
      buffer: Buffer.from(file),
    });
  await page.goto(url + "/apps");
  const api = page.getByRole("link", { name: "Download OpenAPI 3.1" });
  await expect(api).toHaveAttribute("href", "/calendar/api/v2/openapi.json");
  const spec = await page.request.get(url + "/api/v2/openapi.json");
  expect(spec.status()).toBe(200);
  const doc = await spec.json();
  expect(doc.servers.map((s) => s.url)).toEqual([url + "/api/v2"]);
  expect(JSON.stringify(doc)).not.toContain("OwnerBearer");
  const download = page.waitForEvent("download");
  await api.click();
  const downloaded = await download;
  expect(downloaded.suggestedFilename()).toBe("anveio-calendar-v2.json");
  expect(JSON.parse(await readFile(await downloaded.path(), "utf8"))).toEqual(doc);
  await button(page, "Import .ics").click();
  await label(page, "Calendar name").fill("Work");
  await upload(content);
  await expect(page.getByRole("status", { name: "File preview" })).toContainText("1 busy interval");
  await shot(page, "calendar-import");
  const posted = page.waitForRequest((req) => req.url().endsWith("/calendars/ics-feed/save"));
  await button(page, "Import busy times").click();
  const body = (await posted).postData();
  expect(body).not.toMatch(/Hidden|private|SUMMARY|ATTENDEE|BEGIN:|UID:|mailto:|example.test/);
  expect(JSON.parse(body).snapshot.intervals.length).toEqual(1);
  await button(page, "View busy times").click();
  await expect(page.getByRole("dialog")).toContainText("3:00pm");
  await page.goto(url);
  await expect(button(page, "3:00pm")).toBeDisabled();
  await page.goto(url + "/apps");
  const toggle = page.getByRole("switch", { name: "Check for conflicts" });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.goto(url);
  await expect(button(page, "3:00pm")).toBeEnabled();
  await page.goto(url + "/apps");
  await button(page, "Refresh file").click();
  await upload(content.replace("SUMMARY:", "TRANSP:TRANSPARENT\r\nSUMMARY:"));
  await expect(page.getByRole("status", { name: "File preview" })).toContainText(
    "0 busy intervals",
  );
  await expect(button(page, "Replace busy times")).toBeDisabled();
  await page.getByRole("switch", { name: /Clear all previously/ }).click();
  await expect(button(page, "Replace busy times")).toBeEnabled();
  await button(page, "Cancel").click();
  await button(page, "New calendar").click();
  await label(page, "Calendar name").fill("Studio");
  await button(page, "Create calendar").click();
  await page.getByLabel("Add new bookings to").selectOption({ label: "Studio" });
  await expect(page.getByLabel("Add new bookings to").locator("option:checked")).toHaveText(
    "Studio",
  );
  await button(page, "View entries").last().click();
  await button(page, "Add entry").click();
  const modal = page.getByRole("dialog");
  await label(modal, "Title").fill("Time to prepare");
  await label(modal, "Starts").fill(day + "T16:30");
  await label(modal, "Ends").fill(day + "T17:30");
  await button(page, "Save entry").click();
  await expect(modal).toContainText("Time to prepare");
  await shot(page, "calendar-entries");
  await guest.goto(url + "/apps");
  await expect(guest.getByLabel("Add new bookings to").locator("option:checked")).toHaveText(
    "Studio",
  );
  await shot(guest, "calendar-mobile");
  await page.goto(url);
  await expect(button(page, "4:30pm")).toBeDisabled();
}
