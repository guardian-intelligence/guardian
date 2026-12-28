import { expect } from "@playwright/test";
export async function workspaceFlow({ hostPage, visit, url, button, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const create = async (path, data) => {
    const response = await hostPage.request.post(api + path, { headers, data });
    const body = await response.json();
    expect(response.ok(), JSON.stringify(body)).toBe(true);
    return body.data;
  };
  const at = new Date(Date.now() + 1137 * 86400000);
  at.setUTCHours(12, 21, 0, 0);
  const title = "Portfolio conversation";
  const invite = await create("invites", {
    title,
    timeZone: "UTC",
    options: [at.toISOString()],
    lengthInMinutes: 25,
    confirmationPolicy: { type: "always" },
  });
  const b = await create("bookings", {
    eventTypeId: invite.id,
    start: at.toISOString(),
    attendee: { name: "River", email: "river@example.test", timeZone: "Europe/London" },
    notes: "Review project summaries.",
  });
  await create("bookings/" + b.uid + "/note", { note: "Only at review" });
  const phone = await visit(375, 790, "America/Los_Angeles", "light", true);
  const paths = [];
  phone.on("request", (r) => {
    if (r.url().startsWith(api + "workspace")) paths.push(r.url().slice(api.length));
  });
  try {
    await phone.goto(url + "/links");
    const open = button(phone, "Options for " + title);
    await expect(open).toBeVisible();
    const row = open.locator("xpath=ancestor::div[contains(@class, 'av-item')][1]");
    await expect(row).toContainText("Pending");
    expect(paths).toContain("workspace?view=links");
    expect(paths).not.toContain("workspace?view=linkEditor&edit=" + invite.id);
    await open.click();
    const tools = phone.getByRole("dialog", { name: title, exact: true });
    await expect(tools).toBeVisible();
    expect(paths).toContain("workspace?view=linkEditor&edit=" + invite.id);
    await button(tools, "Close").click();
    await phone.goto(url + "/home");
    await expect(phone.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const next = phone.locator("a.av-item");
    await expect(next.first()).toBeVisible();
    expect(await next.count()).toBeLessThanOrEqual(6);
    expect(paths).toContain("workspace?view=home");
    expect(paths).not.toContain("workspace");
    await expect(phone.getByRole("heading", { level: 1 })).toHaveCount(1);
    if (process.env.CALENDAR_CASE === "workspace")
      await expect(next.first().locator(".av-guest-time")).toContainText("Europe/London");
    await shot(phone, "home-summary");
    const arrow = next.first().locator(":scope > svg");
    expect(
      await arrow.evaluate((icon) => {
        const box = icon.getBoundingClientRect(),
          parent = icon.parentElement.getBoundingClientRect();
        return (
          box.left > parent.x + parent.width * 0.8 &&
          Math.abs(box.y + box.height / 2 - (parent.y + parent.height / 2)) < 2
        );
      }),
    ).toBe(true);
    await expect(phone.getByRole("link", { name: /^Needs approval/ })).toHaveAttribute(
      "href",
      "/calendar/bookings?category=Pending",
    );
    await expect(phone.getByRole("link", { name: /^Upcoming/ })).toHaveAttribute(
      "href",
      "/calendar/bookings?category=Upcoming",
    );
    await expect(phone.getByRole("link", { name: /^Booking links/ })).toHaveAttribute(
      "href",
      "/calendar/links",
    );
    // The complete journey can contain other, earlier meetings.
    const target = url + "/bookings?uid=" + b.uid;
    if (await phone.locator('a[href$="uid=' + b.uid + '"]').count()) {
      await phone.locator('a[href$="uid=' + b.uid + '"]').click();
    } else await phone.goto(target);
    const dialog = phone.getByRole("dialog");
    const note = dialog.getByRole("textbox", { name: "Private note", exact: true });
    await expect(note).toHaveValue("Only at review");
    await expect(dialog).toContainText("Review project summaries.");
    await button(dialog, "Confirm").click();
    await expect(dialog).toContainText("· accepted");
    await note.fill("Discuss rough sketches");
    await button(dialog, "Save note").click();
    await expect(button(dialog, "Save note")).toHaveCount(0);
    await phone.reload();
    await expect(note).toHaveValue("Discuss rough sketches");
    await shot(phone, "booking-summary");
    expect(paths).toContain("workspace?view=appointment&uid=" + b.uid);
    expect(paths).not.toContain("workspace");
    await button(dialog, "Close").click();
    await expect(phone.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();
    await expect(phone.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => phone.url()).toBe(url + "/bookings");
    await expect(button(phone, "Filters")).toBeVisible();
    await phone.goto(url + "/home");
    await phone.getByRole("link", { name: /^Today/ }).click();
    await expect(button(phone, "Day")).toHaveAttribute("aria-pressed", "true");
    await phone.goto(url + "/home");
    await phone.getByRole("link", { name: /^Needs approval/ }).click();
    await expect(button(phone, "Unconfirmed")).toHaveAttribute("aria-pressed", "true");
    const seen = paths.length;
    await phone.goto(url + "/bookings?uid=missing");
    await expect(phone.getByRole("heading", { name: "Booking not found" })).toBeVisible();
    expect(paths.slice(seen)).not.toContain("workspace");
    await button(phone, "All bookings").click();
    await expect(button(phone, "Filters")).toBeVisible();
    console.log(
      "Passed minimal home and direct booking, approval, private note edit, reload, close and missing detail.",
    );
  } finally {
    await phone.context().close();
  }
}
