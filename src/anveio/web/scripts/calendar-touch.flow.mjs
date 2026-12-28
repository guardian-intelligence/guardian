import { expect } from "@playwright/test";
export async function touchFlow({ visit, url, button, label, shot, output }) {
  const page = await visit(390, 844, "America/Los_Angeles", "light", true);
  try {
    await page.goto(url);
    const title = label(page, "Meeting title");
    await title.fill("Design discussion");
    const options = page.getByRole("button", { name: /^Organizer and location,/ });
    await options.tap();
    await label(page, "Organizer").fill("Sasha");
    await page.getByPlaceholder("Address or meeting URL").fill("Studio East");
    await options.tap();
    await expect(options).toContainText("Studio East");
    await shot(page, "touch-start");
    for (let m = 0; m < 8; m++) await button(page, "Next month").tap();
    const dates = page.locator(".av-grid button:enabled");
    const change = page.getByRole("button", { name: /^Change date,/ });
    const save = button(page, "Create link");
    const tapDay = async (index) => {
      await dates.nth(index).tap();
      await expect(change).toBeFocused();
      await expect(button(page, "8:00am")).toBeInViewport();
    };
    const back = async (index) => {
      await change.tap();
      await expect(dates.nth(index)).toBeFocused();
      await expect(dates.nth(index)).toBeInViewport();
    };
    await tapDay(4);
    await button(page, "3:30pm").tap();
    await expect(save).toBeInViewport();
    await label(page, "Custom time").fill("15:30");
    await button(page, "Add custom time").tap();
    await expect(page.getByRole("alert")).toContainText("already selected");
    await expect(button(page, "1 of 3 times")).toBeVisible();
    await back(4);
    await tapDay(5);
    await button(page, "1:00pm").tap();
    await back(5);
    await tapDay(8);
    await shot(page, "touch-choose");
    await page.screenshot({ path: output + "/touch-window.png" });
    await label(page, "Custom time").fill("18:10");
    await button(page, "Add custom time").tap();
    await expect(button(page, "2:30pm")).toBeDisabled();
    await button(page, "3 of 3 times").tap();
    const choices = page.locator(".av-choices .av-chip");
    await expect(choices).toHaveCount(3);
    await expect(choices.last()).toContainText("6:10pm");
    await choices.nth(1).tap();
    await expect(button(page, "2 of 3 times")).toBeVisible();
    await expect(button(page, "2:30pm")).toBeEnabled();
    await back(8);
    await tapDay(5);
    await button(page, "1:00pm").tap();
    const mark = await page
      .locator(".av-grid button[aria-pressed=true]")
      .getAttribute("aria-label");
    await page.getByRole("button", { name: /^Time zone,/ }).tap();
    await label(page, "Search time zones").fill("Tokyo");
    await button(page, "Asia/Tokyo").tap();
    await expect(page.locator(".av-grid button[aria-pressed=true]")).not.toHaveAttribute(
      "aria-label",
      mark,
    );
    await expect(page.locator(".av-grid button.marked")).toHaveCount(3);
    await button(page, "3 of 3 times").tap();
    await expect(choices.first()).toContainText(/(?:7|8):30am/);
    await expect(choices.last()).toContainText(/(?:10|11):10am/);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(save).toBeInViewport();
    await page.screenshot({ path: output + "/touch-review.png" });
    await shot(page, "touch-narrow");
    await change.tap();
    await dates.nth(9).focus();
    await page.keyboard.press("Enter");
    await expect(change).toBeFocused();
    await page.keyboard.press("Space");
    await expect(dates.nth(9)).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const calls = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v2/invites/") && r.url().endsWith("/status")) calls.push(r.url());
    });
    await save.tap();
    const result = page.getByRole("heading", { name: "Your link is ready" });
    await expect(result).toBeInViewport();
    await expect(result).toBeFocused();
    await expect(button(page, "Copy link")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: output + "/touch-share.png" });
    expect(calls).toHaveLength(1);
    await button(page, "Check status").focus();
    const refreshed = page.waitForResponse((r) => r.url() === calls[0]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await refreshed;
    await expect(button(page, "Check status")).toBeFocused();
    await shot(page, "touch-created");
    const row = page.locator(".av-invitation > .av-copy");
    const address = label(page, "Invitation link");
    const copy = button(page, "Copy link");
    const code = button(page, "QR code");
    for (const width of [320, 390, 640]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(code.getByText("QR code")).toBeVisible();
      const [area, field, left, right] = await Promise.all(
        [row, address, copy, code].map((element) => element.boundingBox()),
      );
      expect(field.width).toBeGreaterThanOrEqual(220);
      expect(Math.abs(field.width - area.width)).toBeLessThan(1);
      expect(field.y + field.height).toBeLessThan(left.y);
      expect(Math.min(field.height, left.height, right.height)).toBeGreaterThanOrEqual(44);
      expect(Math.abs(left.y - right.y)).toBeLessThan(1);
      expect(left.x + left.width).toBeLessThan(right.x);
      expect(right.x + right.width).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(code.getByText("QR code")).toBeHidden();
    expect((await address.boundingBox()).x).toBeLessThan((await copy.boundingBox()).x);
    await page.setViewportSize({ width: 390, height: 844 });
    await address.focus();
    expect(await address.evaluate((input) => input.selectionEnd - input.selectionStart)).toBe(
      (await address.inputValue()).length,
    );
    const link = await address.inputValue();
    const id = link.split("/").at(-1);
    const headers = { "x-anveio-workspace": "local" };
    const { data } = await (
      await page.request.get(url + "/api/v2/invites/" + id, { headers })
    ).json();
    expect(data.options).toHaveLength(3);
    const format = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Los_Angeles",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    expect(data.options.map((s) => format.format(Date.parse(s)))).toEqual([
      "15:30",
      "13:00",
      "18:10",
    ]);
    expect(data.organizerName).toBe("Sasha");
    expect(data.location).toBe("Studio East");
    expect((await page.request.delete(url + "/api/v2/invites/" + id, { headers })).ok()).toBe(true);
    console.log(
      "Passed mobile touch selection on three dates, duplicate, remove, date-line conversion, sticky review, save and readable links from 320 to 640 px.",
    );
  } finally {
    await page.context().close();
  }
}
