import { expect } from "@playwright/test";
export async function audienceFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const day = new Date(Date.now() + 89 * 86400000).toISOString().slice(0, 10);
  const headers = { "x-anveio-workspace": "local" };
  const path = url + "/api/v2/events";
  const created = await h.request.post(path, {
    headers,
    data: {
      title: "Audio club",
      timeZone: "UTC",
      startTime: day + "T22:00:00Z",
      endTime: day + "T23:00:00Z",
    },
  });
  expect(created.ok()).toBeTruthy();
  const e = (await created.json()).data;
  expect(
    (await h.request.post(path + "/" + e.id + "/publish", { headers, data: {} })).ok(),
  ).toBeTruthy();
  await guest.goto(url + "/e/" + e.slug);
  await button(guest, "Register").click();
  const form = guest.getByRole("dialog");
  await label(form, "Your name").fill("Sol");
  await label(form, "Email address").fill("sol@example.test");
  await form.getByRole("checkbox", { name: /Mark me as maybe/ }).check();
  await button(form, "Confirm registration").click();
  await expect(guest.getByText("Maybe · Place reserved")).toBeVisible();
  await button(guest, "I’m going").click();
  await expect(button(guest, "Mark as maybe")).toBeVisible();
  await h.goto(url + "/events/" + e.id);
  await button(h, "Invitation drafts").click();
  const dialog = h.getByRole("dialog");
  await dialog
    .getByRole("textbox", { name: "Guest emails" })
    .fill("sol@example.test, ky@example.test, ky@example.test");
  await dialog.getByRole("textbox", { name: "Host note" }).fill("A listening session for everyone");
  await button(dialog, "Review recipients").click();
  await expect(dialog.getByText("1 new draft")).toBeVisible();
  await expect(dialog.getByText("already registered")).toBeVisible();
  await expect(dialog.getByText("duplicate")).toBeVisible();
  await shot(h, "draft-preview");
  await button(dialog, "Save drafts").click();
  await expect(button(dialog, "Remove ky@example.test")).toBeVisible();
  await button(dialog, "Done").click();
  await button(h, "Message guests").click();
  await label(dialog, "Subject").fill("New location");
  await dialog.getByRole("textbox", { name: "Message", exact: true }).fill("Look for blue doors.");
  await label(dialog, "Preview later").fill(day + "T20:00");
  await button(dialog, "Preview message").click();
  await expect(dialog.getByText("1 recipient", { exact: true })).toBeVisible();
  await shot(h, "event-message");
  await button(dialog, "Schedule preview").click();
  await button(dialog, "Cancel preview").click();
  await expect(dialog.getByText("Cancelled · Going")).toBeVisible();
  await button(dialog, "Done").click();
  await guest.reload();
  await expect(button(guest, "Mark as maybe")).toBeVisible();
  await expect(guest.getByText("New location")).toHaveCount(0);
  console.log(
    "Passed tentative RSVP and change, private invitation preview, audience count, schedule and cancellation.",
  );
}
