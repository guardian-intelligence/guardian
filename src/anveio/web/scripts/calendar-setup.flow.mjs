import { expect } from "@playwright/test";
export async function setupFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const state = async () =>
    (await (await h.request.get(api + "me/onboarding", { headers })).json()).data;
  await h.goto(url);
  await expect(button(h, "Create link")).toBeDisabled();
  await h.getByRole("link", { name: "Set up calendar" }).click();
  await expect(h.getByRole("heading", { name: "Your details" })).toBeVisible();
  const initial = await state();
  await label(h, "Your display name").fill("Studio host");
  await label(h, "Public username").fill("wrong address");
  await expect(button(h, "Continue")).toBeDisabled();
  await label(h, "Public username").fill(initial.username);
  await button(h, "Continue").click();
  await button(h, "Back").click();
  await expect(label(h, "Your display name")).toHaveValue("Studio host");
  expect(await state()).toEqual(initial);
  await guest.goto(url + "/setup");
  await label(guest, "Your display name").fill("Casey Parker");
  await shot(guest, "setup-mobile");
  await guest.getByRole("button", { name: /^Time zone,/ }).click();
  await label(guest, "Search time zones").fill("Denver");
  await button(guest, "America/Denver").click();
  await button(guest, "Continue").click();
  const linked = guest.getByRole("switch", { name: "Use my time zone for working hours" });
  if (!(await linked.isChecked())) await linked.check();
  const saturday = guest.getByRole("switch", { name: "Saturday", exact: true });
  if (!(await saturday.isChecked())) await saturday.check();
  await shot(guest, "setup-hours");
  await button(guest, "Finish setup").click();
  await expect(guest.getByRole("heading", { name: "Your calendar is ready" })).toBeVisible();
  expect(await state()).toEqual({ ...initial, completedOnboarding: true });
  await guest.getByRole("link", { name: "Create a one-off invite" }).click();
  await expect(button(guest, "Time zone, America/Denver")).toBeVisible();
  await expect(guest.getByRole("button", { name: /^Organizer and location,/ })).toContainText(
    "Casey Parker",
  );
  await guest.getByRole("button", { name: "Show navigation" }).click();
  await expect(guest.getByRole("link", { name: "Set up calendar" })).toHaveCount(0);
  await h.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(h.getByRole("link", { name: "Reload setup" })).toBeVisible();
  await expect(button(h, "Continue")).toBeDisabled();
  const schedule = (await (await h.request.get(api + "schedules/default", { headers })).json())
    .data;
  expect(schedule.timeZone).toBe("America/Denver");
  expect(schedule.availability.some((a) => a.days.includes("Saturday"))).toBe(true);
  console.log(
    "Passed optional organizer setup, Back, guest-free mobile profile, schedule change, stale tab and one-off entry.",
  );
}
