import { expect } from "@playwright/test";
export async function privateLinksFlow({ hostPage, guest, url, button, shot, visit, drop }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const get = async (path) =>
    (await (await hostPage.request.get(api + path, { headers })).json()).data;
  const post = async (path, data, admin = true) => {
    const res = await hostPage.request.post(api + path, { headers: admin ? headers : {}, data });
    const body = await res.json();
    expect(res.ok(), JSON.stringify(body)).toBe(true);
    return body.data;
  };
  const start = new Date(Date.now() + 219 * 86400000);
  while (start.getUTCDay() !== 1) start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCHours(11, 0, 0, 0);
  const day = start.toISOString().slice(0, 10);
  const schedule = await post("schedules", { name: "Student hours", timeZone: "UTC" });
  const e = await post("event-types", {
    title: "Mentoring session",
    slug: "mentoring-session",
    scheduleId: schedule.id,
    from: day,
    to: day,
    windowDays: 270,
    lengthInMinutes: 30,
    hidden: true,
  });
  const route = "event-types/" + e.id + "/private-links";
  const section = (page) => page.getByRole("region", { name: "Private links" });
  const edit = (page) => section(page).getByRole("button", { name: /^Edit private link / });
  const revoke = (page) => section(page).getByRole("button", { name: /^Revoke private link / });
  const limit = (page) => section(page).getByRole("spinbutton", { name: "Booking limit" });
  const zone = (page) => section(page).getByRole("combobox", { name: "Link expires" });
  const phone = await visit(360, 760, "America/Chicago", "light", true);
  try {
    await hostPage.goto(url + "/links");
    await button(hostPage, "Options for " + e.title).click();
    await button(hostPage, "New private link").click();
    await expect(limit(hostPage)).toHaveValue("1");
    await limit(hostPage).fill("2");
    await zone(hostPage).selectOption("custom");
    await expect(button(hostPage, "Create private link")).toBeDisabled();
    await zone(hostPage).selectOption("7");
    await shot(hostPage, "alias-new");
    const dropped = drop(hostPage, api + route, 1);
    await button(hostPage, "Create private link").click();
    await expect(section(hostPage)).toContainText("Private link saved");
    const links = await get(route);
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link).toMatchObject({ version: 1, uses: 0, maxUsageCount: 2, isExpired: false });
    expect(dropped[0].id).toBe(link.id);
    expect(link.bookingUrl).toBe(url + "/i/" + link.id);
    await expect(section(hostPage).getByRole("textbox")).toHaveValue(link.bookingUrl);
    await shot(hostPage, "alias-ready");
    await phone.goto(url + "/edit/" + e.id);
    await button(phone, "Privacy").tap();
    await edit(phone).tap();
    await expect(limit(phone)).toHaveValue("2");
    await section(phone).getByRole("checkbox", { name: "Unlimited" }).check();
    await expect(limit(phone)).toBeDisabled();
    await shot(phone, "alias-edit-phone");
    await guest.goto(link.bookingUrl);
    await expect(guest.getByRole("heading", { name: e.title })).toBeVisible();
    await expect(guest.getByText(/Accept by/)).toBeVisible();
    const b = await post(
      "bookings",
      {
        start: start.toISOString(),
        privateLinkId: link.id,
        attendee: { name: "Morgan", email: "mentor@example.test", timeZone: "UTC" },
      },
      false,
    );
    await button(phone, "Save private link").tap();
    await expect(section(phone)).toContainText(/item has changed/);
    await button(section(phone), "Cancel").tap();
    await expect(section(phone)).toContainText("1 / 2 used");
    await edit(phone).tap();
    await zone(phone).selectOption("14");
    await limit(phone).fill("1");
    const droppedEdit = drop(phone, api + route + "/" + link.id, 1);
    await button(phone, "Close private link").tap();
    await expect(section(phone)).toContainText("Limit reached");
    expect(droppedEdit).toHaveLength(1);
    await expect(section(phone).getByRole("button", { name: /Copy private/ })).toHaveCount(0);
    await guest.reload();
    await expect(guest.getByRole("alert")).toContainText("reached its booking limit");
    await edit(phone).tap();
    await limit(phone).fill("3");
    await expect(section(phone)).toContainText("usable again");
    await button(phone, "Reopen private link").tap();
    await expect(section(phone)).toContainText("1 / 3 used");
    await guest.reload();
    await expect(guest.getByRole("heading", { name: e.title })).toBeVisible();
    await revoke(hostPage).click();
    await button(hostPage, "Confirm revocation").click();
    await expect(section(hostPage)).toContainText("item has changed");
    await button(hostPage, "Keep private link").click();
    await expect(section(hostPage)).toContainText("1 / 3 used");
    await revoke(hostPage).click();
    await button(hostPage, "Confirm revocation").click();
    await expect(section(hostPage).getByRole("textbox")).toHaveCount(0);
    expect(await get(route)).toEqual([]);
    expect((await guest.request.get(api + "i/" + link.id)).status()).toBe(404);
    expect((await get("bookings/" + b.uid)).status).toBe("accepted");
  } finally {
    await phone.context().close();
  }
}
