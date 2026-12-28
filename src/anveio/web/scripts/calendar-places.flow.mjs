import { expect } from "@playwright/test";
export async function placesFlow({ hostPage, url, button, label, shot, visit }) {
  const h = hostPage;
  const phone = await visit(320, 670, "Asia/Tokyo", "light", true);
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const privateLink = "https://video.example.test/room/green-space";
  const privateRoom = "Quiet room, door 6";
  const modal = (p) => p.getByRole("dialog", { name: "Location options" });
  const publicLabel = (p) => modal(p).getByRole("textbox", { name: /Public label/ });
  const controls = (p) => button(p, "Location options");
  const preview = h.getByRole("dialog", { name: "Guest preview" });
  const radio = (p, name) => p.getByRole("radio", { name, exact: true });
  const hidden = /green-space|Quiet room|door 6/;
  const fits = async (node) =>
    expect(await node.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  try {
    await h.goto(url);
    await label(h, "Meeting title").fill("How shall we meet?");
    await controls(h).click();
    await label(modal(h), "Meeting URL").fill("http://video.example.test/");
    await button(modal(h), "Apply locations").click();
    await expect(modal(h).getByRole("alert")).toContainText("https");
    await expect(label(modal(h), "Meeting URL")).toBeFocused();
    await label(modal(h), "Meeting URL").fill(privateLink);
    await publicLabel(h).fill("Video call");
    await expect(publicLabel(h)).toBeFocused();
    await expect(modal(h).locator(".av-place-row strong").last()).toHaveText("Video call");
    await button(modal(h), "Add location").click();
    await label(modal(h), "Place details").fill(privateRoom);
    await publicLabel(h).fill("Video call");
    await expect(publicLabel(h)).toBeFocused();
    await expect(modal(h).locator(".av-place-row strong").last()).toHaveText("Video call");
    await button(modal(h), "Apply locations").click();
    await expect(modal(h).getByRole("alert")).toContainText("different public label");
    await publicLabel(h).fill("Visit the studio");
    await shot(h, "locations-editor");
    await button(modal(h), "Add location").click();
    await modal(h).getByRole("combobox", { name: "Location 3 type" }).selectOption("attendeePhone");
    await button(modal(h), "Apply locations").click();
    await expect(button(h, "3 locations")).toBeVisible();
    await h.getByText("More options", { exact: true }).click();
    await h.getByRole("switch", { name: "Require approval" }).check();
    await h.getByText("More options", { exact: true }).click();
    for (let i = 0; i < 17; i++) await button(h, "Next month").click();
    await h.locator(".av-grid button:enabled").nth(12).click();
    await label(h, "Custom time").fill("18:47");
    await button(h, "Add custom time").click();
    await button(h, "Save draft").click();
    await expect(button(h, "Saved draft")).toBeVisible();
    await h.reload();
    await button(h, "Resume draft").click();
    const panel = h.getByRole("dialog", { name: "Saved draft" });
    await expect(panel).not.toContainText(hidden);
    await button(panel, "Resume").click();
    await expect(button(h, "3 locations")).toBeVisible();
    await button(h, "Preview invite").click();
    await expect(preview).not.toContainText(hidden);
    await preview.locator(".av-slot").first().click();
    await radio(preview, "Visit the studio").check();
    await expect(preview).toContainText("Full location details");
    await expect(button(preview, "Request booking")).toBeDisabled();
    await expect(preview).not.toContainText(hidden);
    await shot(h, "location-preview");
    await button(preview, "Close").click();
    await button(h, "Create link").click();
    const link = await label(h, "Invitation link").inputValue();
    const id = link.split("/").at(-1);
    const actual = (await (await h.request.get(api + "invites/" + id, { headers })).json()).data;
    expect(actual.locations).toHaveLength(3);
    expect(actual.locations[1].location).toBe(privateRoom);
    const prebooking = [];
    // Capture each actual loopback reply before the browser navigates to the
    // receipt. Chromium can discard the previous document’s response bodies.
    const watch = async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      prebooking.push(await response.text());
      await route.fulfill({ response });
    };
    await phone.route(api + "**", watch);
    await phone.goto(link);
    await expect(phone.locator(".av-slot")).toHaveCount(1);
    await expect(phone.locator("body")).not.toContainText(hidden);
    await phone.locator(".av-slot").first().tap();
    await label(phone, "Your name *").fill("Devon");
    await label(phone, "Email address *").fill("devon@example.test");
    const submit = button(phone, "Request booking");
    await submit.tap();
    await expect(submit).toBeVisible();
    await radio(phone, "Call me").tap();
    const callback = phone.getByRole("textbox", { name: /Number for this call/ });
    await callback.fill("+12025550100");
    await shot(phone, "location-phone");
    await radio(phone, "Video call").tap();
    await expect(callback).toHaveCount(0);
    await radio(phone, "Call me").tap();
    await expect(callback).toHaveValue("");
    await radio(phone, "Video call").tap();
    await submit.tap();
    await expect(phone.getByRole("heading", { name: "Your request is pending" })).toBeVisible();
    await expect(phone.locator("main")).toContainText("Video call");
    await expect(phone.locator("main")).not.toContainText(hidden);
    await phone.unroute(api + "**", watch);
    expect(prebooking.length).toBeGreaterThanOrEqual(4);
    const history = prebooking.join("\n");
    expect(history).not.toMatch(hidden);
    expect(history).not.toContain("12025550100");
    await shot(phone, "location-request");
    const bookings = (
      await (await h.request.get(api + "bookings?eventTypeId=" + id, { headers })).json()
    ).data;
    expect(bookings).toHaveLength(1);
    expect(bookings[0].location).toBe(privateLink);
    expect(
      (
        await h.request.post(api + "bookings/" + bookings[0].uid + "/confirm", {
          headers,
          data: {},
        })
      ).status(),
    ).toBe(200);
    await phone.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(phone.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    await expect(phone.getByRole("link", { name: privateLink })).toHaveAttribute(
      "href",
      privateLink,
    );
    await expect(phone.locator("body")).not.toContainText("Quiet room");
    await shot(phone, "location-confirmed");
    await h.goto(url + "/bookings?uid=" + bookings[0].uid);
    const detail = h.getByRole("dialog", { name: "How shall we meet?" });
    const change = h.getByRole("dialog", { name: "Edit location" });
    await button(detail, "Edit location").click();
    await expect(label(change, "Location")).toHaveValue(privateLink);
    await expect(button(change, "Save location")).toBeDisabled();
    await expect(change).not.toContainText("Call me");
    await button(change, "Visit the studio").click();
    await expect(label(change, "Location")).toHaveValue(privateRoom);
    await button(change, "Back").click();
    await button(detail, "Edit location").click();
    await expect(label(change, "Location")).toHaveValue(privateLink);
    await button(change, "Visit the studio").click();
    await shot(h, "booking-location");
    await button(change, "Save location").click();
    await expect(detail).toContainText(privateRoom);
    await phone.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(phone.locator("main")).toContainText(privateRoom);
    await expect(phone.locator("main")).not.toContainText(privateLink);
    await button(detail, "Edit location").click();
    await label(change, "Location").fill("");
    await button(change, "Remove location").click();
    await expect(detail).toContainText("No location set");
    await phone.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(phone.locator("main")).not.toContainText(privateRoom);
    await phone.goto(url);
    await phone.getByRole("button", { name: /^Organizer and location/ }).tap();
    await controls(phone).tap();
    await expect(modal(phone)).toBeVisible();
    await modal(phone).getByRole("combobox").selectOption("attendeeDefined");
    await publicLabel(phone).fill("Your choice");
    await button(modal(phone), "Add location").tap();
    await label(modal(phone), "Place details").fill("Office");
    await modal(phone).getByRole("switch", { name: "Show details before booking" }).check();
    await fits(modal(phone));
    await fits(modal(phone).locator(".av-place-list"));
    await shot(phone, "locations-editor-phone");
    await button(modal(phone), "Apply locations").tap();
    await button(phone, "2 locations").tap();
    await button(modal(phone), "Remove location 2").tap();
    await button(modal(phone), "Remove location 1").tap();
    await button(modal(phone), "Apply locations").tap();
    await expect(phone.getByPlaceholder("Address or meeting URL")).toHaveValue("");
    await h.goto(url + "/links");
    await button(h, "New link").click();
    await label(h, "Title").fill("Place selection");
    await button(h, "Continue").click();
    await controls(h).click();
    await modal(h).getByRole("combobox").selectOption("attendeeAddress");
    await button(modal(h), "Apply locations").click();
    await button(h, "Create link").click();
    await expect(h.getByRole("link", { name: "Place selection", exact: true })).toBeVisible();
    const links = (await (await h.request.get(api + "event-types", { headers })).json()).data;
    const personal = links.find((e) => e.title === "Place selection");
    expect(personal.locations[0].type).toBe("attendeeAddress");
    console.log(
      "Passed host location choices, drafting, preview, guest phone and label privacy, approval, live changes, removal, narrow editor and reusable link.",
    );
  } finally {
    await phone.context().close();
  }
}
