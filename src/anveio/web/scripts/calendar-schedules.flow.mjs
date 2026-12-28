import { expect } from "@playwright/test";
export async function schedulesFlow({ url, button, label, shot, hostPage, guest }) {
  await hostPage.goto(url + "/availability");
  await button(hostPage, "New schedule").click();
  await label(hostPage, "Schedule name").fill("Three studio visits");
  const toggle = (name) => hostPage.getByRole("switch", { name, exact: true });
  await expect(toggle("Sunday")).not.toBeChecked();
  await button(hostPage, "Add hours on Monday").click();
  await button(hostPage, "Copy Monday hours").click();
  const modal = hostPage.getByRole("dialog");
  await button(modal, "Clear").click();
  await modal.getByRole("checkbox", { name: "Saturday", exact: true }).check();
  await button(modal, "Apply hours").click();
  await expect(toggle("Saturday")).toBeChecked();
  await expect(button(hostPage, "Remove hours on Saturday")).toHaveCount(2);
  await button(hostPage, "Use dates only").click();
  await expect(toggle("Monday")).not.toBeChecked();
  await button(hostPage, "Restore weekly hours").click();
  await expect(button(hostPage, "Remove hours on Saturday")).toHaveCount(2);
  await button(hostPage, "Use dates only").click();
  await button(hostPage, "Add override").click();
  await expect(button(modal, "Apply override")).toBeDisabled();
  await button(modal, "Next month").click();
  const dates = modal.locator(".av-grid button:enabled");
  for (const i of [5, 7, 9]) await dates.nth(i).click();
  await expect(modal.locator(".av-grid button[aria-pressed=true]")).toHaveCount(3);
  await label(modal, "Start time").fill("05:10");
  await label(modal, "End time").fill("05:40");
  await shot(hostPage, "override-dates");
  await button(modal, "Apply to 3 dates").click();
  await expect(hostPage.locator(".av-specific-day")).toHaveCount(3);
  await button(hostPage, "Add override").click();
  await button(modal, "Next month").click();
  await expect(modal.locator(".av-grid button:disabled")).toHaveCount(3);
  await button(modal, "Cancel").click();
  await button(hostPage, "Save schedule").click();
  const selected = label(hostPage, "Select schedule");
  await expect(selected.locator("option:checked")).toHaveText("Three studio visits");
  await expect(hostPage.locator(".av-specific-day")).toHaveCount(3);
  await shot(hostPage, "override-only");
  const scheduleId = await selected.inputValue();
  const headers = { "x-anveio-workspace": "local" };
  const path = url + "/api/v2/schedules/" + scheduleId;
  const row = (await (await hostPage.request.get(path, { headers })).json()).data;
  expect(row.availability).toHaveLength(0);
  expect(row.overrides).toHaveLength(3);
  const res = await hostPage.request.post(url + "/api/v2/event-types", {
    headers,
    data: {
      scheduleId,
      title: "Studio dates",
      slug: "studio-dates",
      windowDays: 120,
      lengthInMinutes: 30,
    },
  });
  expect(res.status()).toBe(201);
  await guest.goto(url + "/p/anveio/studio-dates");
  await expect(guest.locator(".av-grid button:enabled")).toHaveCount(3);
  await expect(guest.locator(".av-slot")).toHaveCount(1);
  await shot(guest, "override-guest");
  const changed = await hostPage.request.patch(path, {
    headers,
    data: {
      overrides: [...row.overrides, { date: "2020-01-01", startTime: "00:00", endTime: "00:00" }],
    },
  });
  expect(changed.status()).toBe(200);
  await label(hostPage, "Schedule name").fill("Stale edit");
  await button(hostPage, "Save schedule").click();
  await expect(hostPage.getByRole("alert")).toContainText("item has changed");
  await guest.goto(url + "/availability");
  await label(guest, "Select schedule").selectOption(scheduleId);
  await expect(guest.getByText("Archived overrides (1)")).toBeVisible();
  await guest.getByText("Archived overrides (1)").click();
  await expect(guest.locator(".av-archive .av-specific-day")).toHaveCount(1);
  await guest
    .getByRole("button", { name: /Edit override on/ })
    .first()
    .click();
  await button(guest, "Add hours").click();
  await shot(guest, "override-edit-phone");
  await button(guest, "Update override").click();
  await button(guest, "Save schedule").click();
  await expect(button(guest, "Saved")).toBeVisible();
  console.log(
    "Passed weekday copy, three-date availability, archive, split changes and stale schedule rejection.",
  );
}
