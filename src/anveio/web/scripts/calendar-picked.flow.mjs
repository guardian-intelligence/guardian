import { expect } from "@playwright/test";
export async function pickedFlow({ hostPage, guest, url, button, label, shot }) {
  const title = "Design & <review>";
  const headers = { "x-anveio-workspace": "local" };
  const after = new Date(Date.now() + 90 * 86400000);
  while (after.getUTCDay() !== 2) after.setUTCDate(after.getUTCDate() + 1);
  const from = after.toISOString().slice(0, 10);
  const response = await hostPage.request.post(url + "/api/v2/event-types", {
    headers,
    data: {
      title,
      slug: "design-review",
      from,
      windowDays: 120,
      slotInterval: 15,
      lengthInMinutes: 30,
      lengthInMinutesOptions: [45],
    },
  });
  expect(response.status()).toBe(201);
  await hostPage.addInitScript(() => {
    const payload = {};
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async write(rows) {
          for (const item of rows)
            for (const format of item.types)
              payload[format] = await (await item.getType(format)).text();
        },
        async writeText(text) {
          payload["text/plain"] = text;
        },
      },
    });
    window.calendarClipboard = payload;
  });
  await hostPage.goto(url + "/links");
  await button(hostPage, "Options for " + title).click();
  await button(hostPage, "Embed").click();
  await hostPage.getByRole("button", { name: /^Email embed/ }).click();
  await label(hostPage, "Email duration").selectOption("45");
  const modal = hostPage.getByRole("dialog");
  const picks = modal.locator(".av-time-list button");
  await expect(picks).toHaveCount(30);
  await picks.first().click();
  await picks.nth(6).click();
  const preview = modal.getByRole("region", { name: "Email preview" });
  await expect(preview.getByRole("link")).toHaveCount(3);
  await expect(preview.getByRole("link", { name: "See all available times" })).toBeVisible();
  await shot(hostPage, "email-options");
  await button(hostPage, "Create single-use invite").click();
  const restricted = await label(hostPage, "Private invitation link").inputValue();
  const direct = await preview.getByRole("link").first().getAttribute("href");
  expect(direct).toContain(restricted + "?");
  expect(new URL(direct).searchParams.get("duration")).toBe("45");
  await button(hostPage, "Copy for email").click();
  await expect(button(hostPage, "Copied")).toBeVisible();
  const copy = await hostPage.evaluate(() => window.calendarClipboard);
  expect(copy["text/plain"]).toContain(direct);
  expect(copy["text/html"]).toContain("Design &amp; &lt;review&gt;");
  expect(copy["text/html"]).toContain("See all proposed times");
  expect(copy["text/html"]).not.toMatch(/<review>|mailto:|booking#|example\.test|cal\.com/);
  await shot(hostPage, "email-copy");
  await guest.goto(direct);
  await expect(label(guest, "Your name *")).toBeVisible();
  await expect(guest.getByText(/9:00am – 9:45am/)).toBeVisible();
  await button(guest, "Time zone, America/Los_Angeles").click();
  await label(guest, "Search time zones").fill("New York");
  await button(guest, "America/New York").click();
  await expect(guest.getByText(/12:00pm – 12:45pm/)).toBeVisible();
  await label(guest, "Your name *").fill("Guest using email");
  await label(guest, "Email address *").fill("from-email@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  await guest.goto(restricted);
  await expect(guest.getByRole("alert")).toContainText("reached its booking limit");
  await guest.goto(url + "/p/anveio/design-review");
  await expect(guest.locator(".av-slot").first()).toBeVisible();
  console.log(
    "Passed rich suggestions, restricted link, direct slot, time-zone conversion and parent reuse.",
  );
}
