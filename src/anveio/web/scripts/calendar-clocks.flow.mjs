import { expect } from "@playwright/test";
export async function clocksFlow({ hostPage, visit, url, button, label, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const first = new Date(Date.UTC(new Date().getUTCFullYear() + 2, 10, 1, 5, 45));
  while (first.getUTCDay() !== 0) first.setUTCDate(first.getUTCDate() + 1);
  const starts = [0, 60].map((m) => new Date(+first + m * 60000).toISOString());
  const result = await hostPage.request.post(api + "invites", {
    headers,
    data: {
      title: "A conversation across the clock change",
      timeZone: "UTC",
      options: starts,
      lengthInMinutes: 25,
    },
  });
  expect(result.status()).toBe(201);
  const link = url + "/i/" + (await result.json()).data.id;
  const suggest = link + "?cal.tz=Asia%2FTokyo";
  const page = await visit(360, 800, "Europe/London", "light", true, "en-GB");
  const options = page.locator(".av-slot");
  const zone = async (from, to, filter) => {
    await button(page, "Time zone, " + from).click();
    await label(page, "Search time zones").fill(filter);
    await button(page, to).click();
  };
  try {
    await page.goto(suggest);
    await expect(button(page, "24h")).toHaveAttribute("aria-pressed", "true");
    await expect(options.first()).toContainText("14:45");
    await zone("Asia/Tokyo", "America/New York", "new york");
    await expect(options).toHaveCount(2);
    await expect(options.first()).toContainText(/01:45 (EDT|GMT-4)/);
    await expect(options.last()).toContainText(/01:45 (EST|GMT-5)/);
    await button(page, "12h").click();
    await expect(options.first()).toContainText(/1:45am (EDT|GMT-4)/);
    expect(page.url()).toBe(suggest);
    await page.reload();
    await expect(button(page, "12h")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Time zone, America/New_York")).toBeVisible();
    await expect(options.last()).toContainText(/1:45am (EST|GMT-5)/);
    await shot(page, "clock-change");
    await options.first().click();
    await expect(label(page, "Your name *")).toBeVisible();
    await page.reload();
    await expect(page.getByText(/1:45am (EDT|GMT-4) – 1:10am (EST|GMT-5)/)).toBeVisible();
    await expect(button(page, "Time zone, America/New_York")).toBeVisible();
    await expect(page.getByText(/Clocks move back 1 hour/)).toBeVisible();
    await label(page, "Your name *").fill("Jamie");
    await label(page, "Email address *").fill("jamie@example.test");
    await button(page, "Confirm").click();
    await expect(page.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    const receipt = page.locator(".av-receipt");
    await expect(receipt).toContainText(/1:45am (EDT|GMT-4) – 1:10am (EST|GMT-5)/);
    await expect(receipt).toContainText("America/New York");
    await expect(receipt).toContainText("Clocks move back 1 hour");
    await button(page, "Reschedule").click();
    await expect(button(page, "12h")).toHaveAttribute("aria-pressed", "true");
    await button(page, "24h").click();
    await expect(options.first()).toContainText(/01:45 (EST|GMT-5)/);
    await button(page, "Return to booking").click();
    await expect(receipt).toContainText(/01:45 (EDT|GMT-4) – 01:10 (EST|GMT-5)/);
    await page.reload();
    await expect(receipt).toContainText(/01:45 (EDT|GMT-4) – 01:10 (EST|GMT-5)/);
    const store = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    expect(store).not.toMatch(/New_York|Jamie|jamie@example|Tokyo|14:45/);
    await shot(page, "clock-receipt");
    const day = await hostPage.request.post(api + "invites", {
      headers,
      data: {
        title: "Another link",
        timeZone: "UTC",
        lengthInMinutes: 30,
        options: [new Date(+first + 2 * 86400000).toISOString()],
      },
    });
    expect(day.status()).toBe(201);
    const another = url + "/i/" + (await day.json()).data.id;
    await page.goto(another + "?timeZone=Asia%2FTokyo");
    await expect(button(page, "Time zone, Asia/Tokyo")).toBeVisible();
    await expect(options.first()).toContainText("14:45");
    const isolated = await visit(320, 780, "Europe/London", "light", true, "en-US");
    try {
      await isolated.addInitScript(() => {
        for (const key of ["localStorage", "sessionStorage"]) {
          Object.defineProperty(window, key, {
            get() {
              throw new DOMException("Blocked", "SecurityError");
            },
          });
        }
      });
      await isolated.goto(another);
      await expect(button(isolated, "12h")).toHaveAttribute("aria-pressed", "true");
      await button(isolated, "24h").click();
      await expect(isolated.locator(".av-slot").first()).toContainText("05:45");
      await isolated.locator(".av-slot").first().click();
      await expect(label(isolated, "Your name *")).toBeVisible();
      await expect(isolated.getByText(/05:45 – 06:15/)).toBeVisible();
      await button(isolated, "Back").click();
      await expect(button(isolated, "24h")).toHaveAttribute("aria-pressed", "true");
    } finally {
      await isolated.context().close();
    }
    console.log(
      "Passed guest hour preferences, local zone override, both repeated times, resumed hold, receipt and blocked storage.",
    );
  } finally {
    await page.context().close();
  }
}
