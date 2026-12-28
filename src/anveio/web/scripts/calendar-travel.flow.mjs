import { expect } from "@playwright/test";
export async function travelFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const api = url + "/api/v2/";
  const plan = async () =>
    (
      await (
        await h.request.get(api + "me/travel-schedules", {
          headers: { "x-anveio-workspace": "local" },
        })
      ).json()
    ).data;
  const original = await plan();
  expect(original.items).toHaveLength(0);
  const section = (p) => p.getByRole("region", { name: "Travel schedule" });
  const trip = (p) => section(p).getByRole("button", { name: /Pacific\/Auckland/ });
  const dialog = (p) =>
    p.getByRole("dialog", { name: /Schedule timezone change|Edit trip|Remove trip/ });
  await h.goto(url + "/availability");
  await h.getByRole("link", { name: "Schedule a time zone change" }).click();
  await expect(section(h)).toBeInViewport();
  await button(h, "Schedule timezone change").click();
  const form = dialog(h);
  await form.getByRole("button", { name: /^Time zone,/ }).click();
  await label(h, "Search time zones").fill("Auckland");
  await button(h, "Pacific/Auckland").click();
  const from = await label(form, "First day").inputValue();
  const end = new Date(Date.parse(from) + 12 * 86400000).toISOString().slice(0, 10);
  await label(form, "Last day").fill(end);
  await shot(h, "travel");
  await button(form, "Add trip").click();
  await expect(trip(h)).toContainText("Active");
  const current = await plan();
  expect(current.currentTimeZone).toBe("Pacific/Auckland");
  expect(current.items[0]).toMatchObject({ startDate: from, endDate: end, version: 1 });
  await guest.goto(url + "/settings");
  await trip(guest).click();
  const mobile = dialog(guest);
  await mobile.getByRole("switch", { name: "No end date" }).check();
  await expect(label(mobile, "Last day")).toHaveCount(0);
  await shot(guest, "travel-mobile");
  await trip(h).click();
  await label(form, "Last day").fill(
    new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10),
  );
  await button(form, "Save trip").click();
  await expect(form).toHaveCount(0);
  await button(mobile, "Save trip").click();
  await expect(mobile.getByRole("alert")).toContainText("trip has changed");
  await button(mobile, "Cancel").click();
  await expect.poll(async () => (await plan()).items[0].version).toBe(2);
  await h.goto(url);
  await expect(button(h, "Time zone, Pacific/Auckland")).toBeVisible();
  await expect(h.getByText("Travel hours · Pacific/Auckland")).toBeVisible();
  await button(h, "Time zone, Pacific/Auckland").click();
  await label(h, "Search time zones").fill("Berlin");
  await button(h, "Europe/Berlin").click();
  await button(h, "Use destination time").click();
  await expect(button(h, "Time zone, Pacific/Auckland")).toBeVisible();
  await guest.reload();
  await trip(guest).click();
  await button(mobile, "Remove trip").click();
  await button(mobile, "Confirm removal").click();
  await expect(trip(guest)).toHaveCount(0);
  expect(await plan()).toEqual(original);
  await h.reload();
  await expect(h.getByRole("button", { name: /^Time zone,/ })).toBeVisible();
  await expect(button(h, "Time zone, Pacific/Auckland")).toHaveCount(0);
  console.log(
    "Passed travel dates, destination clock, mobile edit conflict, removal and return home.",
  );
}
