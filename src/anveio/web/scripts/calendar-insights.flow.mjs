import { expect } from "@playwright/test";
export async function insightsFlow({ hostPage, guest, url, button, label, shot }) {
  const page = hostPage;
  async function post(path, data) {
    const res = await page.request.post(url + "/api/v2/" + path, {
      headers: { "x-anveio-workspace": "local" },
      data,
    });
    const result = await res.json();
    expect(res.ok(), JSON.stringify(result.error)).toBe(true);
    return result.data;
  }
  const e = await post("event-types", {
    title: "Meet the team",
    slug: "insight-example",
    lengthInMinutes: 45,
    bookingLimitsCount: { day: 4, month: 8, year: 20 },
    bookingLimitsDuration: { week: 180 },
  });
  const at = new Date(Date.now() + 25 * 86400000);
  at.setUTCHours(3, 45, 0, 0);
  const start = at.toISOString();
  const one = await post("invites", {
    title: "First appointment",
    options: [start],
    lengthInMinutes: 45,
    timeZone: "America/Los_Angeles",
  });
  await post("bookings", {
    eventTypeId: one.id,
    start,
    attendee: { name: "Ava", email: "ava-metrics@example.test", timeZone: "UTC" },
  });
  const reads = [];
  const capture = (r) => {
    if (r.url().startsWith(url + "/api/v2/workspace"))
      reads.push([r.url().slice(url.length), r.postDataJSON()?.detail?.metric]);
  };
  page.on("request", capture);
  await page.goto(url + "/insights");
  await expect(page.getByRole("heading", { name: "Insights" })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("group", { name: "Bookings over time" })).toBeVisible();
  expect(reads.some(([p]) => p === "/api/v2/workspace")).toBeFalsy();
  expect(reads.some(([p]) => p === "/api/v2/workspace?view=insights")).toBeTruthy();
  expect(reads.some(([, metric]) => !!metric)).toBeFalsy();
  await shot(page, "insights");
  await page.getByRole("combobox", { name: "Link", exact: true }).selectOption(one.id);
  const chart = page.getByRole("group", { name: "Bookings over time" });
  await chart.getByRole("button", { name: /, 1 booking$/ }).click();
  await expect(page.getByText("First appointment · Ava")).toBeVisible();
  expect(reads.some(([, metric]) => metric === "created")).toBeTruthy();
  page.off("request", capture);
  await button(page, "Next 30 days").click();
  await expect(page.getByRole("combobox", { name: "Group by" })).toHaveValue("startTime");
  await page
    .getByRole("group", { name: "Chart metric" })
    .getByRole("button", { name: /Scheduled minutes/ })
    .click();
  await expect(page.getByRole("heading", { name: "Scheduled minutes" })).toBeVisible();
  const csv = decodeURIComponent(
    (await page.getByRole("link", { name: "Export trends" }).getAttribute("href")).split(",")[1],
  );
  expect(csv).toContain("Average minutes");
  expect(csv).toContain("45");
  expect(csv).not.toContain("example.test");
  await shot(page, "insights-chart");
  await label(page, "From").fill("2024-01-01");
  await expect(page.getByRole("alert")).toContainText("1 to 366");
  await button(page, "Booking limits").click();
  await page.getByRole("combobox", { name: "Booking link" }).selectOption(e.id);
  await expect(page.getByRole("progressbar", { name: "Link limits per day" })).toHaveAttribute(
    "max",
    "4",
  );
  await expect(page.getByText("180 left")).toBeVisible();
  await shot(page, "insights-limits");
  await guest.goto(url + "/insights");
  const firstBar = guest.locator(".av-chart button").first();
  await expect(firstBar).toBeVisible();
  await expect.poll(async () => (await firstBar.boundingBox())?.width).toBeGreaterThanOrEqual(24);
  await firstBar.focus();
  await guest.keyboard.press("Enter");
  await expect(firstBar).toHaveAttribute("aria-pressed", "true");
  await shot(guest, "insights-touch");
  await button(guest, "Booking limits").click();
  await guest.getByRole("combobox", { name: "Booking link" }).selectOption(e.id);
  await expect(guest.getByText("180 left")).toBeVisible();
  await button(guest, "Next day").click();
  await expect(guest.getByText("180 left")).toBeVisible();
  await shot(guest, "limits-mobile");
  console.log(
    "Passed chart drill-down, time dimension, range check, trend CSV and link capacity on mobile and desktop.",
  );
}
