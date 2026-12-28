import { expect } from "@playwright/test";
export async function linkPagesFlow({ hostPage, url, button, label, drop }) {
  const page = hostPage;
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const prefix = "Workshop preview ";
  const title = (n) => prefix + String(n).padStart(2, "0");
  const created = [];
  for (let i = 1; i <= 26; i++) {
    const r = await page.request.post(api + "event-types", {
      headers,
      data: {
        title: title(i),
        slug: "preview-workshop-" + i,
        lengthInMinutes: 20,
        tags: i === 1 ? ["Correspondence"] : [],
      },
    });
    const reply = await r.json();
    expect(r.ok(), JSON.stringify(reply.error)).toBeTruthy();
    created.push(reply.data);
  }
  const requests = [];
  const collect = (r) => {
    if (r.url().startsWith(api + "workspace")) requests.push({ url: r.url(), method: r.method() });
  };
  page.on("request", collect);
  const search = label(page, "Search links");
  const options = (n) => button(page, "Options for " + title(n));
  const count = (n) => page.getByText(n + " links", { exact: true });
  const slow = Promise.withResolvers();
  let deleted = false;
  try {
    await page.goto(url + "/links");
    await expect(page.locator(".av-rows .av-item")).toHaveCount(25);
    const pending = drop(page, api + "workspace/links", 1, slow.promise);
    await search.fill("Correspondence");
    await expect.poll(() => pending.length).toBe(1);
    await search.fill(prefix);
    await expect(count(26)).toBeVisible();
    slow.resolve();
    await expect(options(1)).toHaveCount(0);
    await button(page, "Next links").click();
    await expect(options(1)).toBeVisible();
    await expect(page.locator(".av-rows .av-item")).toHaveCount(1);
    await expect(button(page, "Next links")).toBeDisabled();
    await expect(search).toBeFocused();
    await button(page, "Previous links").click();
    await expect(options(26)).toBeVisible();
    await label(page, "Filter links by tag").selectOption("Correspondence");
    await expect(options(1)).toBeVisible();
    await expect(page.getByText("1 link", { exact: true })).toBeVisible();
    await label(page, "Filter links by tag").selectOption("");
    await expect(count(26)).toBeVisible();
    await button(page, "Next links").click();
    await options(1).click();
    const modal = page.getByRole("dialog", { name: title(1) });
    await button(modal, "Delete link").click();
    await button(modal, "Confirm deletion").click();
    await expect(count(25)).toBeVisible();
    deleted = true;
    await expect(options(1)).toHaveCount(0);
    await expect(options(26)).toBeVisible();
    await expect(button(page, "Next links")).toHaveCount(0);
    expect(
      requests.some((r) => r.url === api + "workspace/links" && r.method === "POST"),
    ).toBeTruthy();
    expect(requests.some((r) => /Correspondence|Workshop|search=|tag=/i.test(r.url))).toBeFalsy();
  } finally {
    page.off("request", collect);
    slow.resolve();
    for (const e of created.slice(deleted ? 1 : 0))
      await page.request.delete(api + "event-types/" + e.id, { headers });
  }
}
