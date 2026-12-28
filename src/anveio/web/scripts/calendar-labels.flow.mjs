import { expect } from "@playwright/test";
export async function labelsFlow({ hostPage, guest, url, visit, label, button, shot }) {
  const host = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const post = async (path, data, admin = true) => {
    const r = await host.request.post(api + path, { headers: admin ? headers : {}, data });
    const json = await r.json();
    expect(r.ok(), JSON.stringify(json)).toBeTruthy();
    return json.data;
  };
  const title = "Editorial review";
  const instant = new Date(Date.now() + 1191 * 86400000);
  instant.setUTCHours(17, 0, 0, 0);
  const start = instant.toISOString(),
    next = new Date(+instant + 86400000).toISOString();
  const made = await post("invites", {
    title,
    options: [start, next],
    timeZone: "UTC",
    lengthInMinutes: 30,
  });
  await post("event-types", {
    title: "Editorial introduction",
    lengthInMinutes: 15,
    tags: ["Client work"],
  });
  await host.goto(url + "/links");
  const options = button(host, "Options for " + title);
  await label(host, "Search links").fill("Editorial");
  await options.click();
  const dialog = host.getByRole("dialog");
  await button(dialog, "Add tags").click();
  await button(dialog, "Client work").click();
  await label(dialog, "Tag name").fill("Awaiting signoff");
  await button(dialog, "Add tag").click();
  await expect(button(dialog, "Remove tag Awaiting signoff")).toBeVisible();
  await shot(host, "tag-edit");
  await button(dialog, "Save tags").click();
  await expect(dialog.locator(".av-private-tags")).toContainText("Awaiting signoff");
  await button(dialog, "Close").click();
  await label(host, "Filter links by tag").selectOption("Client work");
  await label(host, "Link type or status").selectOption("One-off invites");
  await expect(options).toBeVisible();
  await expect(button(host, "Options for Editorial introduction")).toHaveCount(0);
  await label(host, "Link type or status").selectOption("Closed");
  await expect(host.getByText("No matching links")).toBeVisible();
  await button(host, "Reset filters").click();
  await label(host, "Search links").fill("Editorial");
  await expect(options).toBeVisible();
  await shot(host, "tag-links");
  await guest.goto(url + "/i/" + made.id);
  await expect(guest.getByRole("heading", { name: title })).toBeVisible();
  await expect(guest.locator("body")).not.toContainText("Awaiting signoff");
  const attendee = { name: "Kai", email: "kai@example.test", timeZone: "Europe/Oslo" };
  const saved = await post("bookings", { eventTypeId: made.id, start, attendee }, false);
  expect(saved).not.toHaveProperty("tags");
  await host.goto(url + "/bookings");
  await label(host, "Search bookings").fill("Awaiting signoff");
  const row = host.getByRole("button", { name: /Editorial review · Kai/ });
  await expect(row).toContainText("Client work");
  await row.click();
  await button(dialog, "Edit tags").click();
  await button(dialog, "Remove tag Awaiting signoff").click();
  await label(dialog, "Tag name").fill("Draft approved");
  await button(dialog, "Save tags").click();
  await expect(dialog.locator(".av-private-tags")).toContainText("Draft approved");
  await button(dialog, "Close").click();
  await expect(row).toHaveCount(0);
  await label(host, "Search bookings").fill("");
  await button(host, "Filters").click();
  await dialog.getByText(/Tags · All/).click();
  await dialog.getByRole("checkbox", { name: "Draft approved", exact: true }).check();
  await button(dialog, "Apply filters").click();
  await expect(row).toContainText("Draft approved");
  await shot(host, "tag-bookings");
  await button(host, "Save view").click();
  await label(dialog, "View name").fill("Finished drafts");
  await button(dialog, "Save").click();
  await expect(label(host, "Saved views")).toContainText("Finished drafts");
  await guest.goto(url + "/booking#" + saved.receiptId);
  await expect(guest.locator(".av-receipt")).toContainText("Editorial review");
  await expect(guest.locator("body")).not.toContainText("Draft approved");
  const phone = await visit(375, 824, "UTC", "light", true);
  try {
    await phone.goto(url + "/bookings?uid=" + saved.uid);
    const detail = phone.getByRole("dialog");
    await expect(detail.locator(".av-private-tags")).toContainText("Draft approved");
    await button(detail, "Edit tags").tap();
    await label(detail, "Tag name").fill("Consideration".repeat(3));
    await button(detail, "Add tag").tap();
    await shot(phone, "tag-phone");
    await button(detail, "Save tags").tap();
    await expect(detail.locator(".av-private-tags")).toContainText("Consideration");
  } finally {
    await phone.context().close();
  }
  console.log(
    "Passed private tag picker, link scopes, booking snapshot, saved filter, mobile edits and guest privacy.",
  );
}
