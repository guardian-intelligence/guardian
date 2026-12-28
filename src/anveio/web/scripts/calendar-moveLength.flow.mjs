import { expect } from "@playwright/test";
export async function moveLengthFlow({ hostPage, visit, url, button, label, shot }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const call = async (path, data) => {
    const r = data
      ? await hostPage.request.post(api + path, { headers, data })
      : await hostPage.request.get(api + path, { headers });
    const body = await r.json();
    expect(r.ok(), JSON.stringify(body)).toBe(true);
    return body.data;
  };
  const day = new Date(Date.now() + 176 * 86400000);
  while (day.getUTCDay() !== 3) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  const schedule = await call("schedules", { name: "Studio day", timeZone: "UTC" });
  const e = await call("event-types", {
    title: "Studio consultation",
    slug: "studio-consultation",
    lengthInMinutes: 30,
    lengthInMinutesOptions: [15, 45],
    slotInterval: 15,
    from: date,
    to: date,
    windowDays: 220,
    scheduleId: schedule.id,
  });
  const meeting = await call("bookings", {
    eventTypeId: e.id,
    start: date + "T10:00:00.000Z",
    attendee: { name: "Morgan", email: "morgan@example.test", timeZone: "UTC" },
  });
  const phone = await visit(375, 760, "UTC", "light", true, "en-GB");
  try {
    await phone.goto(url + "/booking#" + meeting.receiptId);
    await button(phone, "Reschedule").tap();
    await expect(button(phone, "30m")).toHaveAttribute("aria-pressed", "true");
    await button(phone, "45m").tap();
    await expect(button(phone, "45m")).toHaveAttribute("aria-pressed", "true");
    await button(phone, "24h").tap();
    const slot = phone.getByRole("button", { name: /^11:00/ }).first();
    await expect(slot).toBeVisible();
    await shot(phone, "change-length");
    await slot.tap();
    await expect(phone.getByText("Duration will change from 30 to 45 minutes.")).toBeVisible();
    await button(phone, "Confirm change").tap();
    await expect(phone.locator(".av-receipt")).toContainText("11:45");
    const current = await call("bookings/" + meeting.uid);
    expect(current).toMatchObject({
      lengthInMinutes: 45,
      start: date + "T11:00:00.000Z",
      end: date + "T11:45:00.000Z",
    });
    await hostPage.goto(url + "/bookings?uid=" + meeting.uid);
    const dialog = hostPage.getByRole("dialog");
    await button(dialog, "Reschedule").click();
    await dialog.getByRole("combobox", { name: "Duration" }).selectOption("15");
    await label(dialog, "Start time").fill("12:00");
    await expect(dialog.getByText("Duration will change from 45 to 15 minutes.")).toBeVisible();
    await expect(button(dialog, "Confirm move")).toBeEnabled();
    await shot(hostPage, "host-change-length");
    await button(dialog, "Confirm move").click();
    await expect(button(dialog, "Reschedule")).toBeVisible();
    await phone.reload();
    await expect(phone.locator(".av-receipt")).toContainText("12:15");
    expect(await call("bookings/" + meeting.uid)).toMatchObject({
      lengthInMinutes: 15,
      start: date + "T12:00:00.000Z",
      end: date + "T12:15:00.000Z",
    });
  } finally {
    await phone.context().close();
  }
  console.log("Passed guest extension, organizer reduction and receipt duration after reload.");
}
