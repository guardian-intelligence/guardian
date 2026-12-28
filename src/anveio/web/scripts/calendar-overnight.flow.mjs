import { expect } from "@playwright/test";
export async function overnightFlow({ visit, url, button, label, shot }) {
  // Only browser time changes. Both future dates are real available server
  // dates. Check navigation after suspension without modifying the DB clock.
  const page = await visit(1280, 850, "America/Los_Angeles", "dark");
  const year = new Date().getUTCFullYear() + 6;
  const before = year + "-12-31";
  const after = year + 1 + "-01-01";
  const local = (t) => new Date(after + "T" + t + ":00Z");
  const network = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.url().includes("/calendar/api/")) network.push(r.method());
  });
  try {
    await page.clock.setFixedTime(local("07:59"));
    await page.goto(url);
    const title = label(page, "Meeting title");
    await title.fill("A draft across New Year");
    const selected = page.locator(".av-grid button[aria-pressed=true]");
    await expect(selected).toHaveAttribute("data-day", after);
    await button(page, "9:30am").click();
    const saved = page.getByRole("button", { name: /^Remove .*9:30am/ });
    await expect(saved).toHaveCount(1);
    const picked = await saved.getAttribute("aria-label");
    await button(page, "Previous month").click();
    await page.locator(".av-grid button[data-day='" + before + "']").click();
    await expect(selected).toHaveAttribute("data-day", before);
    const extra = label(page, "Custom time");
    await extra.fill("20:37");
    await page.clock.setFixedTime(local("08:05"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(selected).toHaveAttribute("data-day", after);
    await expect(selected).toBeEnabled();
    await expect(selected).toHaveAttribute("aria-current", "date");
    await expect(extra).toHaveValue("");
    await expect(title).toHaveValue("A draft across New Year");
    await expect(saved).toHaveAttribute("aria-label", picked);
    await expect(button(page, "Create link")).toBeEnabled();
    await shot(page, "new-year");
    expect(network).toEqual([]);
    console.log(
      "Passed organizer New Year rollover, preserved choices, cleared unfinished time and no writes.",
    );
  } finally {
    await page.context().close();
  }
}
