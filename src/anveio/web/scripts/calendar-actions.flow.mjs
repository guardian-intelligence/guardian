import { expect } from "@playwright/test";
export async function actionsFlow({ hostPage, guest, url, button, label, shot }) {
  const host = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const post = async (path, data) => {
    const response = await host.request.post(url + "/api/v2/" + path, { data, headers });
    const json = await response.json();
    expect(response.ok(), JSON.stringify(json)).toBe(true);
    return json.data;
  };
  const tag = await post("contacts/tags", { name: "Sound department" });
  await post("contacts", {
    name: "June",
    email: "june@example.test",
    phone: "+15551110000",
    tagIds: [tag.id],
  });
  await post("contacts", { name: "Gus", email: "gus@example.test", note: "Internal contact note" });
  const options = [48, 49].map((i) => {
    const at = new Date(Date.now() + i * 86400000);
    at.setUTCHours(3, 20, 0, 0);
    return at.toISOString();
  });
  const event = await post("invites", {
    title: "Studio review",
    timeZone: "America/Los_Angeles",
    lengthInMinutes: 30,
    options,
    allowGuests: true,
  });
  const booking = await post("bookings", {
    eventTypeId: event.id,
    start: options[0],
    attendee: { name: "Sam", email: "sam@example.test", timeZone: "America/New_York" },
  });
  await host.goto(url + "/bookings?uid=" + booking.uid);
  const dialog = host.getByRole("dialog");
  await button(dialog, "Add guests").click();
  await label(dialog, "Guest emails").fill("june@EXAMPLE.test, rae@example.test");
  await dialog
    .getByRole("combobox", { name: "Contacts by tag" })
    .selectOption({ label: "Sound department" });
  await dialog.getByRole("button", { name: /Gus.*gus@example.test/ }).click();
  await shot(host, "booking-guests");
  await button(dialog, "Save guests").click();
  await expect(dialog.getByText(/Guests ·/)).toContainText("gus@example.test", { timeout: 20000 });
  await expect(dialog.getByText(/Guests ·/)).toHaveText(
    "Guests · june@example.test, rae@example.test, gus@example.test",
  );
  await button(dialog, "Request reschedule").click();
  await label(dialog, "Message for the attendee").fill(
    "I’ll be at a recording session. Can we meet the following day?",
  );
  await shot(host, "booking-release");
  await button(dialog, "Release time and prepare request").click();
  const message = label(dialog, "Reschedule message");
  await expect(message).toBeVisible({ timeout: 20000 });
  const path = (await message.inputValue()).split("\n").at(-1);
  expect(path).toBe(url + "/booking#" + booking.receiptId);
  await shot(host, "booking-message");
  await guest.goto(path);
  await expect(guest.getByRole("heading", { name: "Please choose a new time" })).toBeVisible({
    timeout: 20000,
  });
  await expect(guest.getByText(/recording session/)).toBeVisible();
  await expect(guest.locator("body")).not.toContainText("Internal contact note");
  await shot(guest, "booking-replace");
  await button(guest, "Keep cancelled").click();
  await guest.goto(url + "/booking#incomplete");
  await expect(guest.getByText("This private link is incomplete.")).toBeVisible();
  await expect(guest.locator("body")).not.toContainText("recording session");
  await guest.goto(path);
  await expect(guest.getByText(/recording session/)).toBeVisible();
  await expect(guest.getByRole("dialog")).toHaveCount(0);
  await button(guest, "Choose another time").click();
  await expect(guest.locator(".av-slot")).toHaveCount(1, { timeout: 20000 });
  await guest.locator(".av-slot").click();
  await button(guest, "Confirm change").click();
  await expect(guest.getByText("You’re booked")).toBeVisible({ timeout: 20000 });
  await host.reload();
  await expect(dialog).toContainText("accepted", { timeout: 20000 });
  await expect(button(dialog, "Withdraw request")).toHaveCount(0);
  const state = await host.request.get(url + "/api/v2/bookings/" + booking.uid, { headers });
  expect((await state.json()).data.start).toBe(options[1]);
  await host.goto(url + "/bookings");
  await button(host, "Filters").click();
  await dialog.getByText("Attendee and booking details").click();
  await dialog.getByRole("textbox", { name: "Booking UID" }).fill(booking.uid);
  await label(dialog, "Attendee email comparison").selectOption("equals");
  await label(dialog, "Attendee email").fill("Sam@EXAMPLE.test");
  await dialog.getByText("Created and updated dates").click();
  await label(dialog, "Updated from").fill("2026-01-01");
  await shot(host, "booking-search");
  await button(dialog, "Apply filters").click();
  await expect(host.getByText("Studio review · Sam")).toBeVisible();
  await expect(host.locator(".av-rows > button.av-item")).toHaveCount(1);
  await button(host, "Filters").click();
  await dialog.getByText("Attendee and booking details").click();
  await label(dialog, "Attendee email").fill("sam@exam");
  await button(dialog, "Apply filters").click();
  await expect(host.getByRole("heading", { name: "No bookings here" })).toBeVisible();
  console.log(
    "Passed typed, contact and tag guest additions, manual request from organizer, mobile replacement and first time release.",
  );
}
