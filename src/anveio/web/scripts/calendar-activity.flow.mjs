import { expect } from "@playwright/test";
export async function activityFlow({ hostPage, url, button, label, shot, visit }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const area = api + "me/activity";
  const h = hostPage;
  const a = new Date(Date.now() + 305 * 86400000);
  a.setUTCHours(21, 7, 0, 0);
  const first = a.toISOString();
  const later = new Date(+a + 86400000).toISOString();
  const title = "Design walkthrough for activity";
  const name = "Jamila";
  const attendee = { name, email: "jamila@example.test", timeZone: "UTC" };
  const make = await h.request.post(api + "invites", {
    headers,
    data: { title, options: [first, later], lengthInMinutes: 25, timeZone: "UTC" },
  });
  expect(make.status()).toBe(201);
  const eventTypeId = (await make.json()).data.id;
  const count = async () =>
    (await (await h.request.get(area + "?view=count", { headers })).json()).data.unread;
  const initial = await count();
  const buttonOn = (page) => page.getByRole("button", { name: /^Booking activity/ });
  const modal = (page) => page.getByRole("dialog", { name: "Booking activity" });
  const card = (page) => modal(page).getByRole("article").filter({ hasText: title });
  const pageUpdates = [];
  const watch = (r) => {
    if (r.url().startsWith(area)) pageUpdates.push(r.url());
  };
  h.on("request", watch);
  const phone = await visit(390, 844, "America/New_York", "light", true);
  try {
    await h.goto(url);
    await expect(buttonOn(h)).toBeVisible();
    await label(h, "Meeting title").fill("Unfinished invite");
    const receipt = await phone.request.post(api + "bookings", {
      data: { start: first, eventTypeId, attendee, notes: "Private walkthrough notes" },
    });
    expect(receipt.status()).toBe(201);
    const b = (await receipt.json()).data;
    await h.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(buttonOn(h)).toHaveAccessibleName(
      "Booking activity " +
        String(initial + 1) +
        (initial ? " unread guest updates" : " unread guest update"),
    );
    expect(pageUpdates.length).toBeGreaterThan(0);
    expect(pageUpdates.every((x) => x === area + "?view=count")).toBe(true);
    await expect(h.locator("body")).not.toContainText(name);
    await buttonOn(h).click();
    await expect(card(h)).toContainText("New booking");
    await expect(card(h)).toContainText(name);
    await expect(modal(h)).not.toContainText("jamila@example.test");
    await expect(modal(h)).not.toContainText("Private walkthrough notes");
    await shot(h, "activity");
    const guest = { "x-anveio-booking": b.receiptId };
    expect(
      (
        await phone.request.post(api + "guest/reschedule", {
          headers: guest,
          data: { start: later },
        })
      ).ok(),
    ).toBeTruthy();
    const mark = (page) => button(card(page), "Mark read, " + title + " · " + name);
    await mark(h).click();
    await expect(modal(h).getByText(/Newer updates are still unread/)).toBeVisible();
    await expect(card(h)).toContainText("Guest rescheduled");
    await expect(card(h)).toContainText("Previously");
    await expect(mark(h)).toBeEnabled();
    await phone.goto(url);
    await expect(buttonOn(phone)).toHaveAccessibleName(
      "Booking activity " +
        (initial + 1) +
        (initial ? " unread guest updates" : " unread guest update"),
    );
    await buttonOn(phone).tap();
    await expect(card(phone)).toContainText("Guest rescheduled");
    await button(modal(phone), "Unread").tap();
    await expect(card(phone)).toBeVisible();
    await shot(phone, "activity-phone");
    await phone.setViewportSize({ width: 320, height: 690 });
    await expect(card(phone)).toBeVisible();
    expect(await modal(phone).evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(
      true,
    );
    await mark(phone).tap();
    await expect(card(phone)).toHaveCount(0);
    await expect.poll(count).toBe(initial);
    await button(modal(h), "Refresh activity").click();
    await expect(mark(h)).toHaveCount(0);
    await button(modal(h), "Close").click();
    await expect(label(h, "Meeting title")).toHaveValue("Unfinished invite");
    expect(
      (await phone.request.post(api + "guest/cancel", { headers: guest, data: {} })).ok(),
    ).toBeTruthy();
    await buttonOn(h).click();
    await expect(card(h)).toContainText("Guest cancelled");
    await button(modal(h), "Mark page as read").click();
    await expect(mark(h)).toHaveCount(0);
    await card(h).getByRole("link", { name: "View booking" }).click();
    await expect(h.getByRole("dialog")).toContainText("Private walkthrough notes");
    expect(new URL(h.url()).searchParams.get("uid")).toBe(b.uid);
    // The count-only read is mocked here to check every badge width
    // without seeding a hundred synthetic bookings.
    let unread = 1;
    const counter = area + "?view=count";
    await phone.route(counter, (r) => r.fulfill({ json: { status: "success", data: { unread } } }));
    await phone.goto(url);
    await button(phone, "Show navigation").tap();
    await button(phone, "Search calendar").tap();
    const search = phone.getByRole("dialog", { name: "Search calendar" });
    const got = phone.waitForResponse(api + "workspace/search");
    await label(search, "Search").fill(attendee.email);
    const results = await got;
    expect(results.request().method()).toBe("POST");
    expect(results.request().postDataJSON()).toEqual({ search: attendee.email });
    const rows = await results.text();
    expect(rows).toContain(b.uid);
    for (const value of [attendee.email, b.receiptId, "Private walkthrough notes"])
      expect(rows).not.toContain(value);
    const entry = search.getByRole("link", { name: /Jamila/ });
    await expect(entry).toContainText("cancelled");
    await shot(phone, "quick-phone");
    await entry.tap();
    await expect(phone.getByRole("dialog")).toContainText("Private walkthrough notes");
    expect(new URL(phone.url()).searchParams.get("uid")).toBe(b.uid);
    await phone.goto(url);
    for (const n of [1, 20, 103]) {
      unread = n;
      await phone.evaluate(() => window.dispatchEvent(new Event("online")));
      const control = buttonOn(phone);
      await expect(control).toHaveAccessibleName(
        "Booking activity " + (n > 99 ? "99+" : n) + " unread guest update" + (n === 1 ? "" : "s"),
      );
      if (n > 99) await expect(control).toHaveAccessibleDescription(n + " unread guest updates");
      const badge = control.locator(".av-activity-badge");
      await expect(badge).toHaveText(n > 99 ? "99+" : String(n));
      const inside = await badge.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const parent = node.closest("button").getBoundingClientRect();
        const icon = node.parentElement.querySelector("svg").getBoundingClientRect();
        const next = node.closest("button").nextElementSibling.getBoundingClientRect();
        return (
          box.height <= 20 &&
          box.top >= 0 &&
          box.left >= icon.right - 2 &&
          box.right <= parent.right + 1 &&
          box.right < next.left &&
          node.scrollWidth <= node.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth
        );
      });
      expect(inside).toBe(true);
    }
    await shot(phone, "activity-count");
    await phone.unroute(counter);
    await phone.goto(url + "/i/" + eventTypeId);
    await expect(buttonOn(phone)).toHaveCount(0);
    console.log(
      "Passed incoming guest activity, count-only updates, keeping a draft, a stale read, mobile review, cancellation and direct booking access.",
    );
  } finally {
    h.off("request", watch);
    await phone.context().close();
  }
}
