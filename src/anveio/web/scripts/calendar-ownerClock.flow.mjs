import { expect } from "@playwright/test";
export async function ownerClockFlow({ hostPage, visit, url, button, label, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const get = async (path) =>
    (await (await hostPage.request.get(api + path, { headers })).json()).data;
  const post = async (path, data) => {
    const r = await hostPage.request.post(api + path, { headers, data });
    const result = await r.json();
    expect(r.ok(), JSON.stringify(result)).toBe(true);
    return result.data;
  };
  const original = await get("me");
  const created = await post("schedules", { name: "Early calls", timeZone: "Asia/Kathmandu" });
  const clock = (page) => page.getByRole("combobox", { name: "Time format", exact: true });
  const schedule = (page) => page.getByRole("combobox", { name: "Default schedule", exact: true });
  const save = async (page) => {
    await button(page, "Save changes").click();
    await expect(button(page, "Saved")).toBeVisible();
  };
  const phone = await visit(360, 804, "UTC", "light", true, "en-US");
  try {
    await hostPage.goto(url + "/settings");
    await phone.goto(url + "/settings");
    await expect(schedule(phone)).toHaveValue(original.defaultScheduleId);
    await expect(clock(phone)).toHaveValue("12");
    await schedule(hostPage).selectOption(created.id);
    await save(hostPage);
    expect((await get("schedules/default")).id).toBe(created.id);
    // Only touch the clock in the older form. Its stale schedule must not be sent.
    await clock(phone).selectOption("24");
    await save(phone);
    await expect(schedule(phone)).toHaveValue(created.id);
    expect(await get("me")).toMatchObject({ timeFormat: 24, defaultScheduleId: created.id });
    await shot(phone, "personal-clock");
    await hostPage.reload();
    await expect(clock(hostPage)).toHaveValue("24");
    await shot(hostPage, "personal-settings");
    await hostPage.goto(url);
    await expect(button(hostPage, "24h")).toHaveAttribute("aria-pressed", "true");
    await expect(button(hostPage, "08:00")).toBeVisible();
    const start = new Date(Date.now() + 829 * 86400000);
    start.setUTCHours(19, 16, 0, 0);
    const options = [start.toISOString()];
    const offer = await post("invites", {
      title: "A private consultation",
      timeZone: "UTC",
      lengthInMinutes: 25,
      options,
    });
    await phone.goto(url + "/i/" + offer.id);
    await expect(button(phone, "12h")).toHaveAttribute("aria-pressed", "true");
    await phone.getByRole("button", { name: /7:16pm/ }).tap();
    await label(phone, "Your name *").fill("Jay");
    await label(phone, "Email address *").fill("jay@example.test");
    await button(phone, "Confirm").tap();
    await expect(phone.locator(".av-receipt")).toContainText("7:16pm");
    const receiptId = new URL(phone.url()).hash.slice(1);
    const booked = (
      await (
        await phone.request.get(api + "guest", { headers: { "x-anveio-booking": receiptId } })
      ).json()
    ).data;
    const shown = new Intl.DateTimeFormat("en-GB", {
      timeZone: original.timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(start);
    await hostPage.goto(url + "/bookings?uid=" + booked.uid);
    await expect(hostPage.getByRole("dialog")).toContainText(shown);
    await expect(hostPage.getByRole("dialog").locator(".av-guest-time")).toContainText("19:16");
    await hostPage.goto(url + "/invitation/" + offer.id);
    await expect(hostPage.locator(".av-guest-time")).toHaveCount(0);
    await expect(hostPage.locator(".av-invitation")).toContainText("19:16");
    await phone.reload();
    await expect(phone.locator(".av-receipt")).toContainText("7:16pm");
    await hostPage.goto(url + "/bookings");
    await button(hostPage, "Calendar view").click();
    await expect(hostPage.locator(".av-ruler")).toContainText("13:00");
    await expect(hostPage.locator(".av-ruler")).not.toContainText("1pm");
    await button(hostPage, "List view").click();
    const pref = await get("me/invite-defaults");
    await hostPage.request.put(api + "me/invite-defaults", {
      headers: { ...headers, "if-match": String(pref.version) },
      data: { h24: false },
    });
    await hostPage.goto(url);
    await expect(button(hostPage, "12h")).toHaveAttribute("aria-pressed", "true");
    const current = await get("me/invite-defaults");
    const reset = await hostPage.request.delete(api + "me/invite-defaults", {
      headers: { ...headers, "if-match": String(current.version) },
    });
    expect(reset.ok()).toBe(true);
  } finally {
    await phone.context().close();
    await hostPage.request.patch(api + "me", {
      headers,
      data: { timeFormat: original.timeFormat, defaultScheduleId: original.defaultScheduleId },
    });
  }
  console.log(
    "Passed two-device sparse settings, owner 24-hour views, guest 12-hour choice, schedule switch and one-off clock override.",
  );
}
