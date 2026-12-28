import { expect } from "@playwright/test";

// Use the same first-party booking paths for all mutations. Intercept only
// the public status read or the timing of the current browser's response.
export async function closeFlow({ hostPage: h, button, label, url, visit, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const page = await visit(360, 780, "America/Chicago", "light", true);
  const changed = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const name = label(page, "Your name *");
  const confirm = button(page, "Confirm");
  const closed = page.getByRole("heading", { name: "This link is closed" });
  const start = new Date(Date.now() + 1142 * 86400000);
  start.setUTCHours(11, 21, 0, 0);
  const make = async (n) => {
    const options = [0, 90].map((m) => new Date(+start + (n * 1440 + m) * 60000).toISOString());
    const saved = await h.request.post(api + "invites", {
      headers,
      data: {
        title: "Small group review",
        timeZone: "UTC",
        options,
        lengthInMinutes: 20,
      },
    });
    expect(saved.status()).toBe(201);
    const { id } = (await saved.json()).data;
    await page.goto(url + "/i/" + id);
    await page.locator(".av-slot").first().tap();
    await name.fill("Linden");
    await label(page, "Email address *").fill("linden@example.test");
    return { options, id, path: api + "i/" + id };
  };
  const delayed = Promise.withResolvers();
  try {
    const { options, id, path } = await make(0);
    // A failed check cannot clear a form or present a successful booking.
    await page.route(path, (r) => r.abort("failed"), { times: 1 });
    const dropped = page.waitForEvent("requestfailed", (r) => r.url() === path);
    await changed();
    await dropped;
    await expect(name).toHaveValue("Linden");
    await expect(confirm).toBeEnabled();
    const result = await h.request.post(api + "bookings", {
      data: {
        eventTypeId: id,
        start: options[1],
        attendee: {
          name: "Separate visitor",
          email: "second@example.test",
          timeZone: "Europe/Paris",
        },
      },
    });
    expect(result.status()).toBe(201);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(closed).toBeFocused();
    await expect(name).toHaveCount(0);
    await expect(page.getByRole("timer")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Separate visitor");
    await shot(page, "invite-taken-phone");
    const second = await make(1);
    const pause = async (enabled) => {
      const response = await h.request.patch(api + "invites/" + second.id, {
        headers,
        data: { enabled },
      });
      expect(response.ok()).toBe(true);
    };
    await pause(false);
    await changed();
    await expect(closed).toBeVisible();
    await expect(page.getByText("This link is paused.")).toBeVisible();
    await pause(true);
    await button(page, "Check link again").tap();
    await expect(page.locator(".av-slot")).toHaveCount(2);
    const last = await make(2);
    let committed = 0;
    let checks = 0;
    page.on("request", (req) => {
      if (req.url() === last.path) checks++;
    });
    await page.route(
      api + "bookings",
      async (route) => {
        const response = await route.fetch({ maxRedirects: 0 });
        committed = response.status();
        await delayed.promise;
        return route.fulfill({ response });
      },
      { times: 1 },
    );
    await confirm.tap();
    await expect.poll(() => committed).toBe(201);
    await changed();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(button(page, "Saving…")).toBeDisabled();
    await expect(closed).toHaveCount(0);
    delayed.resolve();
    await expect(page.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    expect(checks).toBe(0);
    console.log(
      "Passed closure with an active form, failed check, reconnect, pause, reopen and the guest’s delayed success response.",
    );
  } finally {
    delayed.resolve();
    await page.context().close();
  }
}
