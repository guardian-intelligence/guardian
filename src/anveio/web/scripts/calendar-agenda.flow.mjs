import { expect } from "@playwright/test";
export async function agendaFlow({ hostPage, guest, url, button, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const send = async (path, data) => {
    const res = await hostPage.request.post(api + path, { headers, data });
    const row = await res.json();
    expect(res.ok(), row.error?.message).toBe(true);
    return row.data;
  };
  const base = new Date(Date.now() + 226 * 86400000);
  base.setUTCHours(16, 0, 0, 0);
  const when = (mins) => new Date(base.getTime() + mins * 60000).toISOString();
  const date = when(0).slice(0, 10);
  const ready = await send("invites", {
    title: "Quarterly review",
    options: [when(0)],
    lengthInMinutes: 45,
    beforeEventBuffer: 15,
    afterEventBuffer: 20,
  });
  const b = await send("bookings", {
    eventTypeId: ready.id,
    start: when(0),
    attendee: { name: "Robin", email: "robin@example.test", timeZone: "UTC" },
  });
  await send("busy", { title: "Doctor appointment", start: when(12), end: when(31) });
  await send("calendars/ics-feed/save", {
    name: "Personal calendar",
    timeZone: "UTC",
    ical: [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:example",
      "SUMMARY:External appointment secret",
      "DTSTART:" + date.replaceAll("-", "") + "T180000Z",
      "DURATION:PT40M",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n"),
  });
  const open = await send("invites", {
    title: "Two alternatives",
    options: [when(195), when(245)],
    lengthInMinutes: 30,
  });
  const route = url + "/bookings?view=calendar&date=" + date + "&span=Day";
  const h = hostPage;
  await h.goto(route);
  const show = h.getByRole("checkbox", { name: "Show busy times" });
  const details = h.locator(".av-overlaps");
  await expect(show).toBeChecked();
  await expect(details).toBeVisible();
  await details.locator("summary").click();
  await expect(details).toContainText("Robin");
  await expect(details).toContainText("Doctor appointment");
  const block = (page, pattern) =>
    page.locator(".av-book-column").getByRole("button", { name: pattern });
  await expect(block(h, /Meeting buffer · Quarterly review/)).toHaveCount(2);
  await expect(block(h, /Reserved option · Two alternatives/)).toHaveCount(2);
  await expect(h.locator("body")).not.toContainText("External appointment secret");
  const checkRows = async (page) =>
    expect(
      await page
        .locator(".av-book-column button.av-planned span")
        .evaluateAll(
          (rows) => rows.filter((row) => row.scrollHeight > row.clientHeight + 1).length,
        ),
    ).toBe(0);
  await checkRows(h);
  await shot(h, "agenda");
  await details.getByRole("button").click();
  await expect(h.getByRole("dialog")).toContainText("robin@example.test");
  await button(h.getByRole("dialog"), "Close").click();
  await block(h, /Imported busy time · Personal calendar/).click();
  await expect(h.getByRole("dialog")).toContainText("snapshot");
  await button(h.getByRole("dialog"), "Close").click();
  await show.uncheck();
  await expect(h.locator("[data-busy=true]")).toHaveCount(0);
  await expect(details).toHaveCount(0);
  await expect(block(h, /Quarterly review · Robin/)).toHaveCount(1);
  await show.check();
  await block(h, /Reserved option · Two alternatives/)
    .first()
    .click();
  await expect(h.getByRole("dialog")).toContainText("Reserved until");
  await expect(h.getByRole("dialog").getByRole("link", { name: "View invite" })).toHaveAttribute(
    "href",
    "/calendar/invitation/" + open.id,
  );
  await button(h.getByRole("dialog"), "Close").click();
  await guest.goto(route);
  await expect(block(guest, /Imported busy time/)).toBeVisible();
  await guest.locator(".av-overlaps summary").click();
  await checkRows(guest);
  await shot(guest, "agenda-phone");
  await button(guest, "Month").click();
  await expect(guest.getByRole("button", { name: /Show 1 booking · 6 busy/ })).toBeVisible();
  await shot(guest, "agenda-month-phone");
  const change = h.waitForResponse((r) => r.url() === api + "workspace/revision");
  await send("bookings/" + b.uid + "/cancel", {});
  await h.evaluate(() => window.dispatchEvent(new Event("online")));
  expect((await change).status()).toBe(200);
  await expect(block(h, /Quarterly review · Robin/)).toHaveCount(0);
  await expect(block(h, /Meeting buffer · Quarterly review/)).toHaveCount(0);
  await expect(details).toHaveCount(0);
  console.log(
    "Passed owner calendar layers, conflict review, buffers, private import, mobile controls and live cancellation.",
  );
}
