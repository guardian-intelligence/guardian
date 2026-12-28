import { expect } from "@playwright/test";
export async function lostFlow({ hostPage, guest, other, url, button, label, shot, drop }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const start = new Date(Date.now() + 192 * 86400000);
  start.setUTCHours(5, 17, 0, 0);
  const { data } = await (
    await hostPage.request.post(api + "invites", {
      headers,
      data: {
        title: "Recover a dropped receipt",
        options: [start.toISOString()],
        lengthInMinutes: 20,
      },
    })
  ).json();
  expect(data?.id).toBeDefined();
  const address = url + "/i/" + data.id;
  await guest.goto(address);
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Invited Visitor");
  await label(guest, "Email address *").fill("visitor@example.test");
  await label(guest, "Additional notes").fill("Temporary private note");
  const claims = drop(guest, api + "bookings", 2);
  await button(guest, "Confirm").click();
  await expect(button(guest, "Find my booking")).toBeVisible();
  expect(claims.length).toBe(2);
  expect(claims[0]).toEqual(claims[1]);
  expect(claims[0].status).toBe(201);
  const storage = () =>
    guest.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]));
  const pending = await storage();
  expect(pending).toContain(claims[0].key);
  for (const value of [
    "Invited Visitor",
    "visitor@example.test",
    "Temporary private note",
    claims[0].id,
  ])
    expect(pending).not.toContain(value);
  await other.goto(address);
  await expect(
    other.getByText(/already been|no longer available|already used|closed/i).first(),
  ).toBeVisible();
  await expect(button(other, "Find my booking")).toHaveCount(0);
  await expect(other.locator("body")).not.toContainText("Invited Visitor");
  await guest.reload();
  await expect(button(guest, "Find my booking")).toBeVisible();
  await expect(guest.getByRole("heading", { level: 1, name: "Check your booking" })).toBeVisible();
  await shot(guest, "lost-receipt");
  let writes = 0;
  const count = (r) => {
    if (r.method() !== "GET") writes++;
  };
  guest.on("request", count);
  await button(guest, "Find my booking").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  guest.off("request", count);
  expect(writes).toBe(0);
  const stored = await storage();
  expect(stored).not.toContain(claims[0].key);
  expect(stored).not.toContain("anveio.calendar.claim.");
  expect(guest.url()).toContain("/calendar/booking#");
  const bookings = (
    await (await hostPage.request.get(api + "bookings?eventTypeId=" + data.id, { headers })).json()
  ).data;
  expect(bookings).toHaveLength(1);
  expect(bookings[0].uid).toBe(claims[0].id);
  console.log(
    "Passed both guest replies lost, privacy in a second browser, reload and read-only receipt recovery.",
  );
}
