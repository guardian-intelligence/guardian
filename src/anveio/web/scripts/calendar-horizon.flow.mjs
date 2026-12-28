import { expect } from "@playwright/test";
export async function horizonFlow({ hostPage, guest, other, url, button, label, shot }) {
  const headers = { "x-anveio-workspace": "local" },
    api = url + "/api/v2/";
  const request = async (path, data) => {
    const response = data
      ? await hostPage.request.post(api + path, { headers, data })
      : await hostPage.request.get(api + path, { headers });
    const reply = await response.json();
    expect(response.ok(), JSON.stringify(reply.error)).toBe(true);
    return reply.data;
  };
  const anchor = new Date(Date.now() + 12 * 86400000);
  while (anchor.getUTCDate() > 18) anchor.setUTCDate(anchor.getUTCDate() + 1);
  const day = (i) => new Date(+anchor + 2 * i * 86400000).toISOString().slice(0, 10);
  const schedule = await request("schedules", {
    name: "Four openings",
    timeZone: "UTC",
    availability: [],
    overrides: [0, 1, 2, 3].map((i) => ({ date: day(i), startTime: "05:11", endTime: "05:31" })),
  });
  const link = await request("event-types", {
    title: "Office hours for founders",
    slug: "founder-office",
    scheduleId: schedule.id,
    lengthInMinutes: 20,
    lockTimeZoneToggleOnBookingPage: true,
    timeZone: "UTC",
  });
  const editor = url + "/edit/" + link.id;
  const page = url + "/p/anveio/" + link.slug;
  const dates = () => request("slots?eventTypeId=" + link.id + "&format=days");
  const edit = async (p) => {
    await p.goto(editor);
    await button(p, "Availability").click();
    return p.getByRole("combobox", { name: "Booking window" });
  };
  const save = async (p) => {
    await button(p, "Save").click();
    await expect(button(p, "Saved")).toBeVisible({ timeout: 15000 });
  };
  expect(await dates()).toEqual([0, 1, 2, 3].map(day));
  const mode = await edit(hostPage);
  await mode.selectOption("available");
  const count = label(hostPage, "Available dates");
  await expect(count).toHaveValue("3");
  await count.fill("62");
  await expect(hostPage.getByText("Enter a whole number from 1 to 61.")).toBeVisible();
  await count.fill("2");
  await hostPage.getByRole("switch", { name: /Count weekdays only/ }).check();
  await hostPage.getByRole("switch", { name: /Count weekdays only/ }).uncheck();
  await save(hostPage);
  await shot(hostPage, "window-editor");
  expect(await dates()).toEqual([0, 1].map(day));
  const visible = (p, i) => p.locator('[data-day="' + day(i) + '"]');
  await guest.goto(page);
  await expect(guest.locator(".av-slot")).toHaveCount(1);
  await expect(visible(guest, 0)).toBeEnabled();
  await expect(visible(guest, 2)).toBeDisabled();
  await guest.locator(".av-slot").first().click();
  await expect(label(guest, "Your name *")).toBeVisible();
  await other.goto(page);
  await expect(other.locator(".av-slot")).toHaveCount(1);
  await expect(visible(other, 0)).toBeDisabled();
  await expect(visible(other, 2)).toBeEnabled();
  await expect(visible(other, 3)).toBeDisabled();
  await shot(other, "window-guest");
  await button(guest, "Back").click();
  await expect(guest.locator(".av-slot")).toHaveCount(1);
  await expect.poll(dates).toEqual([0, 1].map(day));
  const mobile = await edit(guest);
  await expect(mobile).toHaveValue("available");
  await mobile.selectOption("weekdays");
  await label(guest, "Number of weekdays").fill("4");
  await expect(guest.getByText(/Through .*Weekend openings/)).toBeVisible();
  await mobile.selectOption("range");
  await label(guest, "Start date").fill(day(2));
  await label(guest, "End date").fill(day(3));
  await label(guest, "End date").blur();
  for (const width of [320, 375, 390]) {
    await guest.setViewportSize({ width, height: 844 });
    const toolbar = guest.locator(".av-heading .av-actions:has(.av-editor-back)");
    const offsets = await toolbar
      .locator(":scope > a, :scope > button")
      .evaluateAll((items) => items.map((x) => x.getBoundingClientRect().top));
    expect(offsets).toHaveLength(4);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(3);
    if (width === 320) await shot(guest, "window-narrow");
  }
  await shot(guest, "window-range");
  await save(guest);
  expect(await dates()).toEqual([2, 3].map(day));
  await mobile.selectOption("unlimited");
  await save(guest);
  expect(await dates()).toEqual([0, 1, 2, 3].map(day));
  console.log(
    "Passed changing booking windows on two devices, guest hold and release, exact range and removing the cutoff.",
  );
}
