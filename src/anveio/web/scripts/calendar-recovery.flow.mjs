import { expect } from "@playwright/test";
export async function recoveryFlow({ hostPage, guest, url, button, label, shot, drop }) {
  const h = hostPage;
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const title = "Recover a temporary connection loss";
  const drafts = async () =>
    (await (await h.request.get(api + "invites", { headers })).json()).data.filter(
      (e) => e.title === title,
    );
  await h.goto(url);
  await label(h, "Meeting title").fill(title);
  await label(h, "Organizer").fill("Test Organizer");
  // Wait for each availability exchange before leaving its calendar month.
  // Otherwise WebKit can cancel a routed request during its continuation.
  const grid = h.locator(".av-time-list .av-scroll");
  await expect(grid).toHaveAttribute("aria-busy", "false");
  for (let n = 0; n < 4; n++) {
    await button(h, "Next month").click();
    await expect(grid).toHaveAttribute("aria-busy", "false");
  }
  await button(h, "2:00pm").click();
  await button(h, "3:00pm").click();
  const creates = drop(h, api + "invites", 2);
  await button(h, "Create link").click();
  await expect(button(h, "Retry save")).toBeVisible();
  const [row] = await drafts();
  expect(creates).toEqual([
    { id: row.id, status: 201, key: expect.any(String) },
    { id: row.id, status: 201, key: creates[0].key },
  ]);
  const key = "anveio.calendar.save.new";
  expect(await h.evaluate((k) => sessionStorage.getItem(k), key)).toBe(creates[0].key);
  await shot(h, "retry-invite");
  await h.reload();
  await button(h, "Find saved invitation").click();
  const link = await label(h, "Invitation link").inputValue();
  expect(link).toBe(url + "/i/" + row.id);
  expect(await h.evaluate((k) => sessionStorage.getItem(k), key)).toBeNull();
  expect(await drafts()).toHaveLength(1);
  await h.goto(url + "/edit/" + row.id);
  await label(h, "Meeting title").fill("Recovered invitation");
  await button(h, "24h").click();
  const edits = drop(h, api + "invites/" + row.id, 2);
  await button(h, "Save changes").click();
  await button(h, "Retry save").click();
  await expect(label(h, "Invitation link")).toHaveValue(link);
  expect(edits[1]).toEqual(edits[0]);
  await expect(h.getByRole("heading", { name: "Invitation updated" })).toBeVisible();
  await expect(button(h, "24h")).toHaveAttribute("aria-pressed", "true");
  const saved = (await (await h.request.get(api + "invites/" + row.id, { headers })).json()).data;
  expect(saved.version).toBe(row.version + 1);
  expect(saved.title).toBe("Recovered invitation");
  await guest.goto(link);
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Mari");
  await label(guest, "Email address *").fill("mari@example.test");
  const claims = drop(guest, api + "bookings", 1);
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  const bookings = (
    await (await h.request.get(api + "bookings?eventTypeId=" + row.id, { headers })).json()
  ).data;
  expect(bookings).toHaveLength(1);
  expect(claims).toEqual([{ status: 201, id: bookings[0].uid, key: expect.any(String) }]);
  console.log(
    "Passed lost create, tab reload, edit retry and dropped guest confirmation with a single booking.",
  );
}
