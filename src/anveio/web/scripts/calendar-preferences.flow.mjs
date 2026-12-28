import { expect } from "@playwright/test";
export async function preferencesFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const section = async (page) => {
    await page.goto(url + "/settings");
    await page.getByText("One-off invite defaults", { exact: true }).click();
    await expect(label(page, "Default meeting title")).toBeVisible();
  };
  await section(h);
  await section(guest);
  const title = "Lab conversation";
  const room = "Private design meeting address";
  await label(h, "Default meeting title").fill(title);
  await label(h, "Default duration in minutes").fill("35");
  await label(h, "Default location").fill(room);
  await h.getByRole("switch", { name: "Require my approval", exact: true }).check();
  await h.getByRole("switch", { name: "Allow extra guests", exact: true }).uncheck();
  await button(h, "24h").click();
  await label(h, "Minimum notice in minutes").fill("120");
  await label(h, "After meeting in minutes").fill("10");
  await button(h, "Save invite defaults").click();
  await expect(h.getByText("Saved for new one-off invites.")).toBeVisible();
  await shot(h, "personal-defaults");
  await label(guest, "Default meeting title").fill("From an old tab");
  await button(guest, "Save invite defaults").click();
  await expect(guest.getByText(/The item has changed/)).toBeVisible();
  await guest.goto(url);
  await expect(label(guest, "Meeting title")).toHaveValue(title);
  await expect(guest.getByRole("combobox", { name: "Duration" })).toHaveValue("35");
  await expect(guest.getByRole("button", { name: /^Organizer and location,/ })).toContainText(room);
  await expect(button(guest, "24h")).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 9; i++) await button(guest, "Next month").click();
  await guest.locator(".av-grid button:enabled").nth(15).click();
  await button(guest, "11:00").click();
  await button(guest, "Create link").click();
  const link = await label(guest, "Invitation link").inputValue();
  const id = link.split("/").at(-1);
  const record = api + "invites/" + id;
  const data = (await (await h.request.get(record, { headers })).json()).data;
  expect(data).toMatchObject({
    location: room,
    hideLocation: true,
    allowGuests: false,
    minimumBookingNotice: 120,
    afterEventBuffer: 10,
    lengthInMinutes: 35,
    confirmationPolicy: { type: "always" },
  });
  expect(await (await h.request.get(api + "i/" + id)).text()).not.toContain(room);
  await button(h, "Restore standard defaults").click();
  await expect(h.getByText("Standard settings restored.")).toBeVisible();
  await h.goto(url);
  await expect(label(h, "Meeting title")).toHaveValue("Quick chat");
  await expect(h.getByPlaceholder("Address or meeting URL")).toHaveValue("");
  await h.goto(url + "/edit/" + id);
  await expect(h.getByPlaceholder("Address or meeting URL")).toHaveValue(room);
  expect((await h.request.delete(record, { headers })).ok()).toBe(true);
  console.log(
    "Passed personal defaults, stale tab, private location, confirmation, reset and independent edit.",
  );
}
