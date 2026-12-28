import { expect } from "@playwright/test";
export async function liveFlow({ hostPage, guest, other, url, button, label, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const method = async (path, data, verb = "POST") => {
    const res = await hostPage.request.fetch(api + path, { headers, data, method: verb });
    const payload = await res.json();
    expect(res.ok(), payload.error?.message).toBe(true);
    return payload.data;
  };
  const date = new Date(Date.now() + 271 * 86400000);
  date.setUTCHours(7, 15, 0, 0);
  const times = [0, 60, 120].map((d) => new Date(date.getTime() + d * 60000).toISOString());
  const event = await method("invites", {
    title: "Review availability",
    options: times.slice(0, 2),
    lengthInMinutes: 20,
    confirmationPolicy: { type: "always" },
  });
  const link = url + "/i/" + event.id;
  const notice = (page) =>
    page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const rows = guest.locator(".av-slot");
  const reads = [];
  const note = (r) => {
    if (r.method() === "GET" && r.url().startsWith(api)) reads.push(r.url().slice(api.length));
  };
  guest.on("request", note);
  await guest.goto(link);
  await expect(rows).toHaveCount(2);
  expect(reads).toEqual(["i/" + event.id]);
  guest.off("request", note);
  const hold = await method("slots/reservations", { eventTypeId: event.id, slotStart: times[0] });
  await notice(guest);
  await expect(rows).toHaveCount(1);
  await method("slots/reservations/" + hold.uid, undefined, "DELETE");
  await notice(guest);
  await expect(rows).toHaveCount(2);
  // An edit between render and selection must lead to a current choice.
  await method(
    "invites/" + event.id,
    { title: "Updated meeting", options: times.slice(1) },
    "PATCH",
  );
  await rows.last().click();
  await expect(guest.getByRole("heading", { name: "Updated meeting" })).toBeVisible();
  await expect(label(guest, "Your name *")).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await other.goto(link);
  await expect(other.locator(".av-slot")).toHaveCount(2);
  await rows.first().click();
  await label(guest, "Your name *").fill("Remy");
  await label(guest, "Email address *").fill("remy@example.test");
  await notice(other);
  await expect(other.locator(".av-slot")).toHaveCount(1);
  await notice(guest);
  await expect(label(guest, "Your name *")).toHaveValue("Remy");
  await button(guest, "Request booking").click();
  await expect(guest.getByRole("heading", { name: "Your request is pending" })).toBeVisible();
  await notice(other);
  await expect(other.getByRole("heading", { name: "This link is closed" })).toBeVisible();
  await expect(other.locator("body")).not.toContainText("Remy");
  await shot(other, "closed-invite");
  const { booking } = await method("invites/" + event.id + "/status", undefined, "GET");
  await method("bookings/" + booking.uid + "/confirm", {});
  await notice(guest);
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  await method("bookings/" + booking.uid + "/cancel", {});
  await notice(guest);
  await expect(guest.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
  console.log(
    "Passed single read, temporary hold, concurrent edit, form preservation, closure, approval and cancellation updates.",
  );
}
