import { expect } from "@playwright/test";
export async function appearanceFlow({ hostPage: h, url, visit, button, label, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  async function request(path, method = "GET", data) {
    const res = await h.request.fetch(api + path, { headers, method, data });
    const reply = await res.json();
    expect(res.ok(), JSON.stringify(reply.error)).toBe(true);
    return reply.data;
  }
  const initial = await request("me");
  const title = "Studio introduction";
  const example = await request("event-types", "POST", {
    title,
    slug: "studio-introduction",
    lengthInMinutes: 30,
  });
  const address = url + "/p/" + initial.username + "/" + example.slug;
  const guest = await visit(360, 800, "Asia/Tokyo", "light", true);
  const desktop = await visit(1280, 870, "America/Toronto", "light");
  const group = (page, name) => page.getByRole("group", { name, exact: true });
  const select = (page, groupName, name) => button(group(page, groupName), name).click();
  const view = (p) => p.getByRole("combobox", { name: "Default view" });
  const saving = async (name = "Save changes") => {
    await button(h, name).click();
    await expect(button(h, "Saved")).toBeVisible();
  };
  try {
    await guest.goto(url + "/settings");
    await expect(group(guest, "Dashboard theme")).toBeVisible();
    await h.goto(url + "/settings");
    await label(h, "Display name").fill("Avery Lee");
    await select(h, "Dashboard theme", "Light");
    await select(h, "Booking page theme", "Dark");
    await select(h, "Corner style", "Sharp");
    await h.getByRole("switch", { name: "Custom brand colors" }).check();
    await label(h, "Light pages").fill("#fff");
    await expect(button(h, "Save changes")).toBeDisabled();
    await label(h, "Light pages").fill("#ffffff");
    await expect(h.getByText(/Choose a darker color/)).toBeVisible();
    await label(h, "Light pages").fill("#4441a3");
    await label(h, "Dark pages").fill("#e4b3ff");
    await label(group(h, "Available layouts"), "Month").uncheck();
    await label(group(h, "Available layouts"), "Week").uncheck();
    await expect(label(group(h, "Available layouts"), "Column")).toBeDisabled();
    await label(group(h, "Available layouts"), "Week").check();
    await view(h).selectOption("week");
    await expect(h.locator(".av-look .av-look-grid.week")).toBeVisible();
    await saving();
    await expect(h.locator(".av-admin")).toHaveAttribute("data-theme", "light");
    await expect(h.locator(".av-look")).toHaveAttribute("data-theme", "dark");
    await expect(h.getByRole("link", { name: /^AL\s*Your profile · Avery Lee$/ })).toBeVisible();
    await shot(h, "appearance");
    // A previously opened settings tab should submit only its own change.
    await select(guest, "Dashboard theme", "Dark");
    await button(guest, "Save changes").tap();
    await expect(button(guest, "Saved")).toBeVisible();
    expect((await request("me")).bookingAppearance).toEqual({
      theme: "dark",
      cornerStyle: "sharp",
      layouts: ["week", "column"],
      brandColors: { light: "#4441a3", dark: "#e4b3ff" },
    });
    await guest.reload();
    await expect(view(guest)).toHaveValue("week");
    await shot(guest, "appearance-phone");
    await desktop.goto(address + "?layout=month");
    await expect(desktop.locator(".av-columns.week")).toBeVisible();
    const toggle = group(desktop, "Booking layout");
    await expect(button(toggle, "Month")).toHaveCount(0);
    await expect(button(toggle, "Week")).toHaveCSS("background-color", "rgb(228, 179, 255)");
    await expect(desktop.locator(".av-visitor")).toHaveCSS("color-scheme", "dark");
    await expect(desktop.locator(".av-booker")).toHaveCSS("border-top-left-radius", "0px");
    await shot(desktop, "branded-week");
    await button(toggle, "Column").click();
    await expect(desktop.locator(".av-columns.column")).toBeVisible();
    await h.goto(url + "/edit/" + example.id);
    await button(h, "Appearance").click();
    const inherit = h.getByRole("switch", { name: /Use account layouts/ });
    await expect(inherit).toBeChecked();
    await inherit.uncheck();
    await expect(view(h)).toHaveValue("week");
    await label(group(h, "Available layouts"), "Month").check();
    await view(h).selectOption("month");
    await inherit.check();
    await inherit.uncheck();
    await expect(view(h)).toHaveValue("month");
    await saving("Save");
    await shot(h, "layout-override");
    await desktop.goto(address);
    await expect(button(toggle, "Month")).toHaveAttribute("aria-pressed", "true");
    await shot(desktop, "branded-month");
    const start = new Date(Date.now() + 240 * 86400000);
    start.setUTCHours(10, 17, 0, 0);
    const invite = await request("invites", "POST", {
      title: "Project coffee",
      lengthInMinutes: 20,
      options: [start.toISOString()],
      timeZone: "UTC",
    });
    await guest.goto(url + "/i/" + invite.id);
    await guest.locator(".av-slot").first().tap();
    await label(guest, "Your name *").fill("Dana");
    await label(guest, "Email address *").fill("dana@example.test");
    await expect(button(guest, "Confirm")).toHaveCSS("background-color", "rgb(228, 179, 255)");
    await shot(guest, "branded-confirm");
    await button(guest, "Confirm").tap();
    await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    await expect(guest.locator(".av-visitor")).toHaveCSS("color-scheme", "dark");
    await shot(guest, "branded-receipt");
    const previous = (await request("me")).bookingAppearance;
    await request("me", "PATCH", {
      bookingAppearance: { ...previous, theme: "light", layouts: ["column"] },
    });
    await desktop.reload();
    await expect(button(toggle, "Month")).toHaveAttribute("aria-pressed", "true");
    await expect(button(toggle, "Month")).toHaveCSS("background-color", "rgb(68, 65, 163)");
    await shot(desktop, "branded-light");
    await h.reload();
    await button(h, "Appearance").click();
    await inherit.check();
    await saving("Save");
    await desktop.reload();
    await expect(desktop.locator(".av-columns.column")).toBeVisible();
    await expect(toggle).toHaveCount(0);
  } finally {
    await guest.context().close();
    await desktop.context().close();
    await request("me", "PATCH", {
      name: initial.name,
      theme: initial.theme,
      bookingAppearance: initial.bookingAppearance ?? {
        theme: initial.theme,
        layouts: ["month", "week", "column"],
        cornerStyle: "rounded",
      },
    });
  }
  console.log(
    "Passed dashboard and guest themes, contrast, inherited and per-link layouts, mobile receipt and two-device settings.",
  );
}
