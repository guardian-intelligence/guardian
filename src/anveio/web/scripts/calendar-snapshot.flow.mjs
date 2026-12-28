import { expect } from "@playwright/test";
export async function snapshotFlow({ hostPage, guest, url, button, label, shot }) {
  const page = hostPage;
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(
    Date.now(),
  );
  const anchor = new Date(today + "T12:00:00Z");
  anchor.setUTCMonth(anchor.getUTCMonth() + 2, 0);
  while ([0, 6].includes(anchor.getUTCDay())) anchor.setUTCDate(anchor.getUTCDate() - 1);
  const seq = anchor.toISOString().slice(0, 10).replaceAll("-", "");
  const title = "Monthly reporting";
  const file = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:private-export-fixture",
    "DTSTART;TZID=America/Los_Angeles:" + seq + "T163000",
    "DURATION:PT10M",
    "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
    "SUMMARY:Private subject",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const tapImport = async () =>
    label(page, "iCalendar file").setInputFiles({
      name: "local.ics",
      mimeType: "text/calendar",
      buffer: Buffer.from(file),
    });
  await page.goto(url + "/apps");
  await button(page, "Import .ics").click();
  await label(page, "Calendar name").fill(title);
  await tapImport();
  const preview = page.getByRole("status", { name: "File preview" });
  await expect(preview).toContainText("Repeats expanded through");
  await expect(preview).not.toContainText("Private subject");
  const posted = page.waitForRequest((r) => r.url().endsWith("/calendars/ics-feed/save"));
  const result = page.waitForResponse((r) => r.url().endsWith("/calendars/ics-feed/save"));
  await button(page, "Import busy times").click();
  const body = (await posted).postDataJSON();
  expect(body.snapshot.intervals.length).toBeGreaterThan(11);
  expect(JSON.stringify(body)).not.toMatch(
    /Private subject|private-export-fixture|VCALENDAR|SUMMARY|RRULE|BYSETPOS/,
  );
  const { data: c } = await (await result).json();
  await expect(page.getByText(/to keep later dates open/)).toBeVisible();
  await shot(page, "import-coverage");
  // A short stale projection mimics an organizer who has not refreshed their export.
  const short = await page.request.post(api + "calendars/ics-feed/save", {
    headers,
    data: { externalId: c.id, snapshot: { ...body.snapshot, through: today } },
  });
  expect(short.ok()).toBeTruthy();
  await guest.goto(url);
  await label(guest, "Meeting title").fill("Check before sharing");
  await expect(guest.getByRole("link", { name: "Refresh calendars" })).toHaveAttribute(
    "href",
    "/calendar/apps",
  );
  await expect(button(guest, "12:30pm")).toBeDisabled();
  await shot(guest, "refresh-coverage");
  await page.reload();
  const row = page
    .locator("div.av-stack")
    .filter({ has: page.getByText(title, { exact: true }) })
    .filter({ has: button(page, "Refresh file") })
    .last();
  await button(row, "Refresh file").click();
  await tapImport();
  await expect(preview).toContainText("Repeats expanded through");
  await button(page, "Replace busy times").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(guest, "Check availability again").click();
  await expect(button(guest, "12:30pm")).toBeEnabled();
  await expect(label(guest, "Meeting title")).toHaveValue("Check before sharing");
  await expect(guest.getByRole("link", { name: "Refresh calendars" })).toHaveCount(0);
  expect(
    (
      await page.request.post(api + "calendars/ics-feed/disconnect", {
        headers,
        data: { id: c.id },
      })
    ).ok(),
  ).toBeTruthy();
  console.log(
    "Passed browser-only recurrence parsing, months, privacy, coverage limit and in-place refresh.",
  );
}
