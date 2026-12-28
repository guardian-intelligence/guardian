import { expect } from "@playwright/test";
export async function absencesFlow({ hostPage, guest, other, url, button, label, shot, drop }) {
  const h = hostPage;
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const post = async (path, data, host = true) => {
    const res = await h.request.post(api + path, { headers: host ? headers : {}, data });
    const reply = await res.json();
    expect(res.ok(), JSON.stringify(reply.error)).toBe(true);
    return reply.data;
  };
  const start = new Date(Date.now() + 315 * 86400000);
  while (start.getUTCDay() !== 2 || start.getUTCDate() > 23)
    start.setUTCDate(start.getUTCDate() + 1);
  const date = (days) => new Date(+start + days * 86400000).toISOString().slice(0, 10);
  const at = (day, hm) => date(day) + "T" + hm + ":00.000Z";
  const hours = await post("schedules", { name: "Holiday hours", timeZone: "UTC" });
  const e = await post("event-types", {
    title: "Winter visits",
    slug: "visits-by-appointment",
    scheduleId: hours.id,
    lengthInMinutes: 25,
    slotInterval: 30,
    from: date(0),
    to: date(3),
    windowDays: 365,
    lockTimeZoneToggleOnBookingPage: true,
    timeZone: "UTC",
  });
  const booking = await post(
    "bookings",
    {
      eventTypeId: e.id,
      start: at(0, "09:00"),
      attendee: { name: "Drew", email: "drew@example.test", timeZone: "UTC" },
    },
    false,
  );
  const offer = await post("invites", {
    title: "Check-in after lunch",
    options: [at(0, "19:23"), at(1, "20:33")],
    timeZone: "UTC",
    lengthInMinutes: 21,
  });
  const open = async (p) => {
    await p.goto(url + "/availability");
    await button(p, "Out of office").click();
  };
  const dialog = (p) => p.getByRole("dialog");
  const visible = (p) => dialog(p).getByRole("switch", { name: /^Show on booking pages/ });
  await open(h);
  await button(h, "Add time off").click();
  const form = dialog(h);
  const miss = drop(h, api + "workspace/time-off", 1);
  await label(form, "First day").fill(date(0));
  await expect(button(form, "Check again")).toBeVisible();
  expect(miss[0].status).toBe(200);
  await expect(button(form, "Add time off")).toBeDisabled();
  await button(form, "Check again").click();
  await expect(button(form, "Add time off")).toBeEnabled();
  await label(form, "Last day").fill(date(1));
  await label(form, "Private reason").fill("Internal team retreat");
  await form.locator("summary").click();
  await label(form, "Private notes").fill("Do not share private notes");
  const hits = form.getByRole("region", { name: "Conflicts during time off" });
  await expect(hits.getByRole("link", { name: /Drew/ })).toHaveAttribute(
    "href",
    "/calendar/bookings?uid=" + booking.uid,
  );
  await expect(hits.getByRole("link", { name: /Check-in after lunch/ })).toHaveCount(2);
  await expect(visible(h)).not.toBeChecked();
  await shot(h, "time-off-review");
  const late = await post(
    "bookings",
    {
      eventTypeId: e.id,
      start: at(0, "11:00"),
      attendee: { name: "Sam", email: "later@example.test", timeZone: "UTC" },
    },
    false,
  );
  const stale = h.waitForResponse(
    (r) => r.url() === api + "me/ooo" && r.request().method() === "POST",
  );
  await button(form, "Add time off").click();
  expect((await stale).status()).toBe(409);
  await expect(form.getByRole("alert")).toContainText("Your calendar changed");
  await expect(hits.getByRole("link", { name: /Sam/ })).toHaveAttribute(
    "href",
    "/calendar/bookings?uid=" + late.uid,
  );
  await expect(label(form, "Private notes")).toHaveValue("Do not share private notes");
  await expect(button(form, "Add time off")).toBeDisabled();
  await button(form, "I’ve reviewed the changes").click();
  const lost = drop(h, api + "me/ooo", 1);
  await button(form, "Add time off").click();
  await expect(form.getByRole("alert")).toBeVisible();
  expect(lost[0].status).toBe(201);
  await button(form, "Add time off").click();
  const edit = (p) => button(p, "Edit time off, Internal team retreat");
  await expect(edit(h)).toBeVisible();
  await expect(edit(h)).toHaveCount(1);
  const page = url + "/p/anveio/" + e.slug;
  await guest.goto(page);
  const marker = guest.locator('[data-day="' + date(0) + '"]');
  await expect(marker).toBeDisabled();
  await expect(marker).not.toHaveAttribute("aria-label", /Out of office/);
  await expect(guest.getByRole("region", { name: "Time off" })).toHaveCount(0);
  await edit(h).click();
  await visible(h).check();
  await form.getByRole("combobox", { name: "Public reason" }).selectOption("public_holiday");
  await label(form, "Public message").fill("The studio is closed. See you on Thursday!");
  await button(form, "Save time off").click();
  await expect(h.getByText(/Public notice/)).toBeVisible();
  await guest.reload();
  const notice = guest.getByRole("region", { name: "Time off" });
  await expect(notice).toContainText("The studio is closed");
  await expect(marker).toBeDisabled();
  await expect(marker).toHaveAttribute("aria-label", /Out of office, Public holiday/);
  await expect(guest.locator("body")).not.toContainText("Internal team retreat");
  await expect(guest.locator("body")).not.toContainText("Do not share private notes");
  await shot(guest, "away-phone");
  await other.goto(page);
  await expect(other.getByRole("region", { name: "Time off" })).toContainText("Public holiday");
  await expect(other.locator(".av-slot").first()).toBeVisible();
  await shot(other, "away-desktop");
  await open(guest);
  await edit(guest).click();
  const affected = dialog(guest).getByRole("region", { name: "Conflicts during time off" });
  await expect(affected.getByRole("link", { name: /Check-in after lunch/ })).toHaveCount(2);
  await affected.getByRole("link", { name: /Drew/ }).focus();
  await expect(affected.getByRole("link", { name: /Drew/ })).toBeInViewport();
  await shot(guest, "time-off-mobile");
  await visible(guest).uncheck();
  await button(dialog(guest), "Save time off").click();
  await expect(dialog(guest)).toHaveCount(0);
  await other.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(other.getByRole("region", { name: "Time off" })).toHaveCount(0);
  await button(guest, "Remove time off, Internal team retreat").click();
  await button(dialog(guest), "Confirm removal").click();
  await expect(edit(guest)).toHaveCount(0);
  const listing = (await (await h.request.get(api + "i/" + offer.id)).json()).data;
  expect(listing.options).toHaveLength(2);
  const saved = (await (await h.request.get(api + "bookings/" + booking.uid, { headers })).json())
    .data;
  expect(saved.start).toBe(booking.start);
  console.log(
    "Passed days away, review of bookings and offers, opt-in public holiday and mobile removal without moving the booking.",
  );
}
