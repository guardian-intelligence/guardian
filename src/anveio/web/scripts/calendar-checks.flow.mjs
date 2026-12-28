import { expect } from "@playwright/test";
import { fold } from "./calendar-transitions.mjs";
export async function checksFlow({ hostPage, url, button, label, shot }) {
  await hostPage.goto(url + "/links");
  await hostPage.getByRole("link", { name: "Office hours", exact: true }).click();
  await button(hostPage, "Troubleshooter").click();
  await label(hostPage, "Date").fill(fold);
  await label(hostPage, "Start time").fill("01:30");
  const options = hostPage.getByRole("combobox", { name: "Which occurrence?" });
  await expect(options.locator("option")).toHaveCount(2);
  await options.selectOption({ index: 1 });
  await expect(hostPage.getByRole("status", { name: "Availability result" })).toContainText(
    "Unavailable",
  );
  await shot(hostPage, "troubleshooter");
  await hostPage.goto(url + "/bookings");
  await hostPage.getByText(/Office hours · Second Guest/).click();
  await button(hostPage, "Reschedule").click();
  const dialog = hostPage.getByRole("dialog");
  // The main journey closes today with a date override. Use a future
  // weekday for the independent regular-hours exception, even if today's
  // first appointment falls later than the requested morning time.
  const target = new Date(Date.now() + 14 * 86400000);
  while (target.getUTCDay() !== 1) target.setUTCDate(target.getUTCDate() + 1);
  await label(dialog, "Date").fill(target.toISOString().slice(0, 10));
  await label(dialog, "Start time").fill("06:30");
  await expect(dialog.getByRole("status", { name: "Availability result" })).toContainText(
    "Outside working hours",
  );
  await expect(button(dialog, "Confirm move")).toBeDisabled();
  await dialog.getByRole("switch", { name: /Override the selected/ }).check();
  await shot(hostPage, "override");
  await button(dialog, "Move with override").click();
  await expect(button(dialog, "Reschedule")).toBeVisible();
  await dialog.getByText("History", { exact: true }).click();
  await expect(dialog).toContainText("Organizer override");
  await expect(dialog).toContainText("Outside working hours");
  await shot(hostPage, "override-history");
  console.log(
    "Passed organizer availability explanation, repeated hour and private scheduling exception.",
  );
}
