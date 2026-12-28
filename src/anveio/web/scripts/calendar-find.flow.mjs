import { expect } from "@playwright/test";
export async function findFlow({ hostPage, visit, url, button, label, shot }) {
  const phone = await visit(390, 844, "America/Los_Angeles", "light", true);
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const anchor = new Date(Date.now() + 292 * 86400000);
  anchor.setUTCDate(anchor.getUTCDate() + ((8 - anchor.getUTCDay()) % 7));
  const day = anchor.toISOString().slice(0, 10);
  const lookup = (page, condition = () => true) =>
    page.waitForResponse((r) => {
      const u = new URL(r.url());
      return (
        u.pathname.endsWith("/invites/suggestions") &&
        r.status() === 200 &&
        condition(u.searchParams)
      );
    });
  try {
    const h = hostPage;
    let searches = 0;
    h.on("request", (r) => {
      if (r.url().includes("/invites/suggestions?")) searches++;
    });
    await h.goto(url);
    await expect(button(h, "Find times")).toBeEnabled();
    expect(searches).toBe(0);
    const open = lookup(h);
    await button(h, "Find times").focus();
    await h.keyboard.press("Enter");
    await open;
    const wide = h.getByRole("dialog", { name: "Find times" });
    await label(wide, "Find from").fill(day);
    await expect(button(wide, "Add 3 times")).toBeEnabled();
    await shot(h, "finder");
    await h.keyboard.press("Escape");
    await expect(wide).toHaveCount(0);
    await expect(button(h, "Create link")).toBeDisabled();
    await phone.goto(url);
    await label(phone, "Meeting title").fill("Collaboration across time zones");
    for (let m = 0; m < 6; m++) await button(phone, "Next month").tap();
    await phone.locator(".av-grid button:enabled").nth(11).tap();
    await button(phone, "8:00am").tap();
    await button(phone, "Find times").tap();
    const modal = phone.getByRole("dialog", { name: "Find times" });
    await label(modal, "Find from").fill(day);
    await modal.getByRole("switch", { name: "Match guest hours" }).tap();
    await button(modal, "Time zone, America/Los_Angeles").tap();
    await label(phone, "Search time zones").fill("New York");
    const observed = lookup(
      phone,
      (q) => q.get("guestTimeZone") === "America/New_York" && q.get("from") === day,
    );
    await button(phone, "America/New York").tap();
    const { data } = await (await observed).json();
    expect(data.recommended).toHaveLength(2);
    await expect(modal.getByText("2 of 2 selected")).toBeVisible();
    await expect(modal.locator(".av-match small")).toHaveCount(2);
    const layout = async () => {
      const body = modal.locator(".av-finder");
      const add = modal.locator(".av-finder-add");
      await expect(add).toBeInViewport({ ratio: 1 });
      const rect = await body.boundingBox();
      expect(rect.y + rect.height).toBeLessThanOrEqual((await add.boundingBox()).y);
      expect(await body.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    };
    await layout();
    await shot(phone, "finder-phone");
    await button(modal, "Clear").tap();
    await expect(button(modal, "Add 0 times")).toBeDisabled();
    await modal.getByText(/Choose from all/).tap();
    const list = modal.locator(".av-finder-grid button");
    await list.first().tap();
    await expect(button(modal, "Add 1 time")).toBeEnabled();
    await phone.setViewportSize({ width: 320, height: 630 });
    await layout();
    await shot(phone, "finder-narrow");
    await button(modal, "Clear").tap();
    await button(modal, "Use suggestions").tap();
    await expect(button(modal, "Add 2 times")).toBeEnabled();
    const block = await h.request.post(api + "busy", {
      headers,
      data: {
        title: "New commitment",
        start: data.recommended[0],
        end: new Date(Date.parse(data.recommended[0]) + 60000).toISOString(),
      },
    });
    expect(block.ok()).toBe(true);
    const id = (await block.json()).data.id;
    await button(modal, "Add 2 times").tap();
    await expect(phone.locator(".av-chip")).toHaveCount(3);
    await expect(phone.locator(".av-chip.danger")).toHaveCount(1);
    await expect(button(phone, "Create link")).toBeDisabled();
    await expect(button(phone, "Find times")).toBeDisabled();
    expect((await h.request.delete(api + "busy/" + id, { headers })).ok()).toBe(true);
    await button(phone, "Check availability again").tap();
    await expect(button(phone, "Create link")).toBeEnabled();
    await button(phone, "Create link").tap();
    const link = await label(phone, "Invitation link").inputValue();
    await expect(button(phone, "Time zone, America/New_York")).toBeVisible();
    await expect(phone.getByText(/Your time/)).toHaveCount(3);
    const record = api + "invites/" + link.split("/").at(-1);
    const saved = (await (await h.request.get(record, { headers })).json()).data;
    expect(saved.options).toHaveLength(3);
    for (const start of data.recommended) expect(saved.options).toContain(start);
    expect(saved.timeZone).toBe("America/Los_Angeles");
    expect(JSON.stringify(saved)).not.toContain("America/New_York");
    expect((await h.request.delete(record, { headers })).ok()).toBe(true);
    console.log(
      "Passed time finder, dual zones, manual picks, narrow phone, concurrent busy block, save and share preview.",
    );
  } finally {
    await phone.context().close();
  }
}
