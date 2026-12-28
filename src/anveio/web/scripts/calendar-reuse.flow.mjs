import { expect } from "@playwright/test";
export async function reuseFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const info = async (path) => {
    const r = await h.request.get(api + path, { headers });
    expect(r.ok()).toBe(true);
    return (await r.json()).data;
  };
  const start = new Date(Date.now() + 333 * 86400000);
  start.setUTCHours(16, 0, 0, 0);
  const settings = {
    title: "Office hours with design",
    organizerName: "Casey",
    lengthInMinutes: 35,
    timeZone: "America/New_York",
    minimumBookingNotice: 20,
    beforeEventBuffer: 10,
    afterEventBuffer: 15,
    allowGuests: false,
    confirmationPolicy: { type: "always" },
    bookingFields: [{ slug: "goal", type: "text", label: "Main goal" }],
    holdOptions: false,
    hideLocation: true,
  };
  const result = await h.request.post(api + "invites", {
    headers,
    data: {
      ...settings,
      options: [start.toISOString()],
      description: "Private client context",
      location: "Hidden meeting room",
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    },
  });
  const old = (await result.json()).data;
  expect(old).toBeTruthy();
  const booked = await h.request.post(api + "bookings", {
    data: {
      eventTypeId: old.id,
      start: start.toISOString(),
      attendee: { name: "Taylor", email: "taylor@example.test", timeZone: "UTC" },
      bookingFieldsResponses: { goal: "Confidential project" },
    },
  });
  expect(booked.ok()).toBe(true);
  const prev = (await booked.json()).data;
  await h.goto(url + "/links");
  await button(h, "Options for " + old.title).click();
  const action = (page) => page.getByRole("link", { name: "Use as template" });
  await expect(action(h)).toHaveAttribute("href", "/calendar?template=" + old.id);
  await action(h).click();
  await expect(label(h, "Meeting title")).toHaveValue(settings.title);
  await h.getByRole("link", { name: "Start fresh" }).click();
  await expect(label(h, "Meeting title")).toHaveValue("Quick chat");
  await guest.goto(url + "/invitation/" + old.id);
  await expect(guest.getByRole("heading", { name: "Approval needed" })).toBeVisible();
  await action(guest).click();
  await expect(label(guest, "Meeting title")).toHaveValue(settings.title);
  await expect(guest.getByRole("combobox", { name: "Duration" })).toHaveValue("35");
  await expect(guest.getByText("New invite from a template.")).toBeVisible();
  await expect(guest.getByText(/Taylor|Confidential project|Private client context/)).toHaveCount(
    0,
  );
  await expect(button(guest, "Create link")).toBeDisabled();
  await guest.getByRole("button", { name: /^Organizer and location,/ }).click();
  await expect(label(guest, "Organizer")).toHaveValue(settings.organizerName);
  await expect(guest.getByPlaceholder("Address or meeting URL")).toHaveValue("");
  await shot(guest, "reuse");
  await label(guest, "Meeting title").fill("New design conversation");
  for (let m = 0; m < 7; m++) await button(guest, "Next month").click();
  await guest.locator(".av-grid button:enabled").nth(14).click();
  await button(guest, "9:30am").click();
  await button(guest, "Create link").click();
  const freshId = (await label(guest, "Invitation link").inputValue()).split("/").at(-1);
  expect(freshId).not.toBe(old.id);
  const current = await info("invites/" + freshId);
  expect(current).toMatchObject({
    ...settings,
    title: "New design conversation",
    location: "",
    description: "",
    expiresAt: null,
  });
  expect(current.options).toHaveLength(1);
  expect(current.options[0]).not.toBe(start.toISOString());
  expect((await info("invites/" + old.id + "/status")).booking.uid).toBe(prev.uid);
  expect((await h.request.delete(api + "invites/" + freshId, { headers })).ok()).toBe(true);
  expect(
    (await h.request.post(api + "bookings/" + prev.uid + "/decline", { headers, data: {} })).ok(),
  ).toBe(true);
  console.log(
    "Passed private invite reuse, blank start, date reset, guest isolation and unchanged original request.",
  );
}
