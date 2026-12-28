import { expect } from "@playwright/test";
export async function hostReviewFlow({ hostPage, guest, url, button, label, shot, visit, drop }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const get = async (path) =>
    (await (await hostPage.request.get(api + path, { headers })).json()).data;
  const post = async (path, data) => {
    const r = await hostPage.request.post(api + path, { headers, data });
    const body = await r.json();
    expect(r.ok(), JSON.stringify(body)).toBe(true);
    return body.data;
  };
  const date = new Date(Date.now() + 206 * 86400000);
  while (date.getUTCDay() !== 4) date.setUTCDate(date.getUTCDate() + 1);
  const day = date.toISOString().slice(0, 10);
  const hours = await post("schedules", { name: "Consultations", timeZone: "UTC" });
  const e = await post("event-types", {
    title: "Project introduction",
    description: "A quick conversation about the project and where we can help.",
    slug: "guest-project-introduction",
    lengthInMinutes: 30,
    lengthInMinutesOptions: [45],
    slotInterval: 15,
    scheduleId: hours.id,
    from: day,
    to: day,
    windowDays: 260,
    hidden: true,
  });
  await hostPage.goto(url + "/links");
  await button(hostPage, "Options for " + e.title).click();
  await hostPage.getByRole("link", { name: "Book for a guest" }).click();
  const toggle = (page) => page.getByRole("switch", { name: "Book any time" });
  const name = (page) => page.getByRole("textbox", { name: /Guest name/ });
  const email = (page) => page.getByRole("textbox", { name: /Guest email/ });
  const slot = (page) => page.getByRole("button", { name: /^07:00\s+Outside working hours/ });
  await expect(toggle(hostPage)).not.toBeChecked();
  await button(hostPage, "24h").click();
  await expect(button(hostPage, "10:00")).toBeVisible();
  await expect(slot(hostPage)).toHaveCount(0);
  await shot(hostPage, "host-standard");
  const formURL = hostPage.url();
  const username = (await get("me")).username;
  await guest.goto(url + "/p/" + username + "/" + e.slug + "?bookAnyTime=true");
  await expect(guest.getByRole("heading", { name: e.title })).toBeVisible();
  await expect(toggle(guest)).toHaveCount(0);
  await toggle(hostPage).click();
  await button(hostPage, "45m").click();
  await expect(slot(hostPage)).toBeVisible();
  await hostPage.getByRole("combobox", { name: "Filter by hour" }).selectOption("07");
  await shot(hostPage, "host-any-time");
  await slot(hostPage).click();
  await expect(button(hostPage, "Confirm booking")).toBeDisabled();
  await name(hostPage).fill("Alex Morgan");
  await email(hostPage).fill("alex-morgan@example.test");
  await button(hostPage, "Time zone, UTC").click();
  await label(hostPage, "Search time zones").fill("Katmandu");
  await expect(button(hostPage, "Asia/Kathmandu")).toBeVisible();
  await label(hostPage, "Search time zones").fill("Kathmandu");
  await button(hostPage, "Asia/Kathmandu").click();
  const approve = label(hostPage, "Override for this meeting only");
  await approve.check();
  await expect(button(hostPage, "Confirm booking")).toBeEnabled();
  await shot(hostPage, "host-approval");
  const start = day + "T07:00:00.000Z";
  await post("busy", { start, end: day + "T07:20:00.000Z", title: "Private engagement" });
  await button(hostPage, "Confirm booking").click();
  await expect(hostPage.getByText(/The restrictions for this time changed/)).toBeVisible();
  await button(hostPage, "Back").click();
  await slot(hostPage).click();
  await expect(approve).not.toBeChecked();
  await expect(name(hostPage)).toHaveValue("Alex Morgan");
  await expect(hostPage.getByText("A blocked time overlaps this meeting")).toBeVisible();
  await expect(hostPage.getByText("Private engagement")).toHaveCount(0);
  await approve.check();
  const lost = drop(hostPage, api + "bookings/force/owner", 1);
  await button(hostPage, "Confirm booking").click();
  const dialog = hostPage.getByRole("dialog", { name: e.title });
  await expect(dialog).toBeVisible();
  expect(lost).toHaveLength(1);
  expect(lost[0].status).toBe(201);
  const uid = new URL(hostPage.url()).searchParams.get("uid");
  expect(uid).toBe(lost[0].id);
  expect(await get("bookings/" + uid)).toMatchObject({
    start,
    lengthInMinutes: 45,
    attendee: { name: "Alex Morgan", timeZone: "Asia/Kathmandu" },
    status: "accepted",
  });
  await dialog.getByText("History", { exact: true }).click();
  await expect(dialog.getByText(/Organizer override/)).toBeVisible();
  await expect(dialog).toContainText("Outside working hours, A blocked time overlaps this meeting");
  expect((await get("bookings/" + uid + "/availability-overrides")).items).toHaveLength(1);
  const phone = await visit(360, 760, "Asia/Kathmandu", "light", true);
  try {
    await phone.goto(formURL + "?name=Private&email=fake@example.test");
    await expect(toggle(phone)).not.toBeChecked();
    await toggle(phone).tap();
    await label(phone, "Custom time").fill("14:07");
    await button(phone, "Check").tap();
    await expect(phone.getByText("Off the start-time grid")).toBeVisible();
    await expect(name(phone)).toHaveValue("");
    await expect(email(phone)).toHaveValue("");
    await shot(phone, "host-phone-review");
    await button(phone, "Back").tap();
    await label(phone, "Custom time").fill("07:23");
    await button(phone, "Check").tap();
    await expect(phone.getByText("A booking overlaps this meeting")).toBeVisible();
    await toggle(phone).tap();
    await button(phone, "24h").tap();
    await button(phone, "10:00").tap();
    await name(phone).fill("Sam");
    await email(phone).fill("sam@example.test");
    await button(phone, "Confirm booking").tap();
    await expect(phone.getByRole("dialog", { name: e.title })).toBeVisible();
  } finally {
    await phone.context().close();
  }
}
