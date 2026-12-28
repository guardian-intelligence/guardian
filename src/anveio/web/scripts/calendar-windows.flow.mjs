import { expect as browserExpect } from "@playwright/test";
// Wait for both steps of the 366-day query and the full dense grid to paint.
const expect = browserExpect.configure({ timeout: 20000 });
export async function windowsFlow({ guest, hostPage, url, button, label, shot, expectGuestTools }) {
  const headers = { "x-anveio-workspace": "local" };
  const path = url + "/api/v2/event-types";
  const make = await hostPage.request.post(path, {
    headers,
    data: {
      title: "Minute grid",
      windowDays: 366,
      lengthInMinutes: 1,
      slotInterval: 1,
      layouts: ["month", "week", "column"],
    },
  });
  expect(make.status()).toBe(201);
  const { data } = await make.json();
  const day = new Date(Date.now() + 120 * 86400000);
  while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1);
  const first = day.toISOString().slice(0, 10);
  const another = new Date(+day + 14 * 86400000).toISOString().slice(0, 10);
  const requests = [];
  function record(req) {
    const query = new URL(req.url());
    if (query.pathname.endsWith("/slots")) requests.push(query.searchParams);
  }
  guest.on("request", record);
  const address = url + "/p/anveio/" + data.slug + "?timeZone=America%2FLos_Angeles&date=" + first;
  await guest.goto(address);
  await expect(guest.locator(".av-slot")).toHaveCount(480);
  await expect(guest.locator(".av-slot").last()).toHaveText("4:59pm");
  expect(requests).toHaveLength(2);
  expect(requests[0].get("format")).toEqual("days");
  expect(requests[1].get("displayFrom")).toBe(first);
  await expectGuestTools();
  const list = await guest.evaluate(
    async (date) => window.readCalendarTool("list_available_times", { date }),
    another,
  );
  expect(list.date).toBe(another);
  expect(list.times.length).toBe(480);
  expect(list.times[479]).toMatch(/:59:00.000Z$/);
  await guest.evaluate(
    async (time) => window.readCalendarTool("select_time", { time }),
    list.times[0],
  );
  await expect(label(guest, "Your name *")).toBeVisible();
  await button(guest, "Back").click();
  await expect(guest.locator(".av-slot")).toHaveCount(480);
  await label(guest, "Filter by hour").selectOption("14");
  await expect(guest.locator(".av-slot")).toHaveCount(60);
  await expect(guest.locator(".av-slot").first()).toHaveText("2:00pm");
  expect(await guest.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(1500);
  await shot(guest, "minute-grid");
  await button(guest, "Next month").click();
  await expect(guest.locator(".av-slot")).toHaveCount(480);
  await expect
    .poll(() => requests.at(-1).get("displayFrom").slice(0, 7))
    .not.toBe(first.slice(0, 7));
  await guest.locator(".av-slot").nth(301).click();
  await expect(guest.getByText(/2:01pm – 2:02pm/)).toBeVisible();
  await button(guest, "Back").click();
  await expect(guest.locator(".av-slot")).toHaveCount(480);
  guest.off("request", record);
  await hostPage.goto(address + "&layout=week");
  await expect(hostPage.locator(".av-slot")).toHaveCount(2400);
  await hostPage.locator(".av-slot").last().click();
  await expect(label(hostPage, "Your name *")).toBeVisible();
  await button(hostPage, "Back").click();
  await expect(hostPage.locator(".av-slot")).toHaveCount(2400);
  await button(hostPage, "Next dates").click();
  await expect(hostPage.locator(".av-slot")).toHaveCount(2400);
  console.log(
    "Passed 366-day minute grid, separate date and visible time requests, cross-page selection, and week navigation.",
  );
}
