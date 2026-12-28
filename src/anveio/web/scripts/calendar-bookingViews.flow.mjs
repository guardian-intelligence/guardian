import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function bookingViewsFlow({
  hostPage,
  visit,
  url,
  button,
  label,
  shot,
  drop,
  output,
}) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  async function post(path, data) {
    const response = await hostPage.request.post(api + path, { headers, data });
    const reply = await response.json();
    expect(response.ok(), JSON.stringify(reply.error)).toBeTruthy();
    return reply.data;
  }
  const base = new Date(Date.now() + 1339 * 86400000);
  base.setUTCHours(17, 12, 0, 0);
  const title = (n) => "Quarterly check-in " + String(n).padStart(2, "0");
  const choices = [];
  for (let n = 1; n <= 12; n++) {
    const start = new Date(+base + 86400000 * n).toISOString();
    const link = await post("invites", {
      title: title(n),
      timeZone: "UTC",
      options: [start],
      lengthInMinutes: 23,
    });
    const booking = await post("bookings", {
      eventTypeId: link.id,
      start,
      attendee: {
        name: "Mika " + n,
        email: "review" + n + "@example.test",
        timeZone: "Asia/Tokyo",
      },
      notes: "Read only on review",
    });
    choices.push({ link, booking });
  }
  const extra = [];
  for (let i = 1; i <= 40; i++)
    extra.push(
      await post("event-types", {
        title: "Office call " + i,
        slug: "quarterly-office-" + i,
        lengthInMinutes: 23,
      }),
    );
  const page = await visit(375, 780, "America/Los_Angeles", "light", true);
  const searches = [];
  page.on("request", (r) => {
    if (r.url().startsWith(api + "workspace")) searches.push(r.url());
  });
  const deferred = Promise.withResolvers();
  const open = (n) => page.getByRole("button", { name: new RegExp(title(n) + " · Mika") });
  const dialog = page.getByRole("dialog");
  const filter = label(page, "Filter by link");
  const query = label(page, "Search bookings");
  const download = async () => {
    const completed = page.waitForEvent("download");
    await button(page, "Export CSV").click();
    const file = await completed;
    expect(file.suggestedFilename()).toBe("anveio-bookings.csv");
    const path = output + "/sample-filtered.csv";
    await file.saveAs(path);
    return readFile(path, "utf8");
  };
  try {
    await page.goto(url + "/bookings?category=Upcoming");
    await expect(filter.locator('option[value="find"]')).toHaveCount(1);
    await expect(filter.locator('option[value="' + choices[0].link.id + '"]')).toHaveCount(0);
    await query.fill("Quarterly check-in");
    await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
    await expect(open(1)).toBeVisible();
    const localTime = open(1).locator(".av-guest-time");
    const guestDate = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Tokyo",
    }).format(new Date(choices[0].booking.start));
    await expect(localTime).toContainText("Asia/Tokyo");
    await expect(localTime).toContainText(guestDate);
    await expect(localTime).toContainText(/0?2:12/);
    await expect(open(11)).toHaveCount(0);
    await button(page, "Next").click();
    await expect(open(11)).toBeVisible();
    await expect(open(1)).toHaveCount(0);
    await shot(page, "history-phone");
    const csv = await download();
    expect(csv.split("\r\n")).toHaveLength(13);
    expect(csv).toContain("review1@example.test");
    expect(csv).toContain("review12@example.test");
    expect(csv).not.toContain("Read only on review");
    expect(csv).not.toContain(choices[0].booking.receiptId);
    const lost = drop(page, api + "workspace/bookings", 1, deferred.promise);
    await query.fill("review2@example.test");
    await expect.poll(() => lost.length).toBe(1);
    await query.fill("review1@example.test");
    await expect(open(1)).toBeVisible();
    deferred.resolve();
    await expect(open(2)).toHaveCount(0);
    await query.fill("");
    await filter.selectOption("find");
    const find = label(dialog, "Search all links");
    await find.fill("Quarterly check-in");
    await expect(dialog.getByText(title(1), { exact: true })).toBeVisible();
    await shot(page, "history-search");
    await dialog.getByText(title(1), { exact: true }).click();
    await expect(filter).toHaveValue(choices[0].link.id);
    await expect(filter.locator("option:checked")).toHaveText(title(1));
    await expect(open(1)).toBeVisible();
    await expect(open(2)).toHaveCount(0);
    expect(
      searches.some(
        (s) =>
          s.includes("appointment") ||
          s === api + "workspace" ||
          /review|Quarterly|example\.test/i.test(s),
      ),
    ).toBe(false);
    await open(1).click();
    await expect(dialog.getByText("Read only on review", { exact: true })).toBeVisible();
    await post("bookings/" + choices[0].booking.uid + "/note", {
      note: "A change from the other browser",
    });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(dialog.getByRole("textbox", { name: "Private note", exact: true })).toHaveValue(
      "A change from the other browser",
    );
    await button(dialog, "Close").click();
    await button(page, "Filters").click();
    await dialog.getByText("Links · 1", { exact: true }).click();
    await find.fill(title(2));
    const candidate = dialog.getByRole("button", { name: new RegExp(title(2)) });
    await candidate.click();
    await expect(candidate).toHaveAttribute("aria-pressed", "true");
    await button(dialog, "Apply filters").click();
    await expect(open(1)).toBeVisible();
    await expect(open(2)).toBeVisible();
    expect((await download()).split("\r\n")).toHaveLength(3);
    await button(page, "Calendar view").click();
    const link = label(page, "Calendar link");
    await link.selectOption("find");
    await find.fill(title(1));
    await dialog.getByText(title(1), { exact: true }).click();
    await expect(link.locator("option:checked")).toHaveText(title(1));
    await label(page, "Go to date").fill(choices[0].booking.start.slice(0, 10));
    await expect(open(1)).toBeVisible();
    await expect(open(1)).toHaveAttribute("title", /Guest time · Asia\/Tokyo/);
    expect((await download()).split("\r\n")).toHaveLength(2);
    await page.reload();
    await expect(link.locator("option:checked")).toHaveText(title(1));
    await expect(open(1)).toBeVisible();
    expect(searches).not.toContain(api + "workspace");
    console.log(
      "Passed paging, older link search, out-of-order filters, focused note refresh and CSV of every matching page or a single calendar period.",
    );
  } finally {
    deferred.resolve();
    await page.context().close();
    for (const item of extra)
      await hostPage.request.delete(api + "event-types/" + item.id, { headers });
  }
}
