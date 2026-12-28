import { expect } from "@playwright/test";
export async function copiesFlow({ visit, url, button, shot }) {
  // The preview rejects provider configuration. Simulate the private HTTP
  // projection here, with a fresh context, separate from API/transport tests.
  const page = await visit(390, 844, "America/New_York", "light", true);
  const base = url + "/api/v2/calendars",
    list = base + "/google/copies";
  const first = { start: "2032-06-01T17:00:00Z", end: "2032-06-01T17:30:00Z" };
  const next = { start: "2032-06-03T19:00:00Z", end: "2032-06-03T19:30:00Z" };
  const initial = {
    uid: "meeting",
    title: "Project plan",
    status: "add",
    revision: "first-version",
    current: first,
    saved: null,
  };
  let row = initial;
  const writes = [];
  async function draw() {
    await button(page, "Refresh calendar copies").click();
  }
  try {
    await page.goto(url + "/apps");
    await expect(button(page, "Import .ics")).toBeVisible();
    await expect(page.getByRole("region", { name: "Private calendar copies" })).toHaveCount(0);
    await page.route(base, async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      const body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, data: { ...body.data, privateCopies: "google" } },
      });
    });
    await page.route(list + "**", async (route) => {
      const req = route.request();
      if (req.method() === "GET" && req.url() === list)
        return route.fulfill({
          json: { status: "success", data: { enabled: true, items: row ? [row] : [] } },
        });
      const post = {
        method: req.method(),
        url: req.url(),
        headers: req.headers(),
        body: req.postDataJSON(),
      };
      writes.push(post);
      if (writes.length === 1) {
        row = { ...row, current: next, revision: "second-version" };
        return route.fulfill({
          status: 412,
          json: { status: "error", error: { message: "Review the current times." } },
        });
      }
      row =
        row?.status === "remove"
          ? null
          : { ...row, saved: row.current, status: "copied", revision: "third-version" };
      return route.fulfill({ json: { status: "success", data: { updated: true } } });
    });
    await page.reload();
    const region = page.getByRole("region", { name: "Private calendar copies" });
    await button(page, "Copy time").tap();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("10:00am");
    await expect(dialog).toContainText("times only");
    await button(dialog, "Cancel").tap();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([]);
    await button(page, "Copy time").tap();
    await button(dialog, "Copy busy time").tap();
    await expect(region).toContainText("Review the current times.");
    await expect(region).toContainText("12:00pm");
    await button(page, "Copy time").tap();
    await expect(dialog).toContainText("12:00pm");
    await button(dialog, "Copy busy time").tap();
    await expect(region.getByText("Copied", { exact: true })).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({
      method: "POST",
      url: list + "/meeting",
      headers: { "if-match": "first-version" },
    });
    expect(writes[1].headers["if-match"]).toBe("second-version");
    expect(writes[1].body).toEqual({ action: "add" });
    row = { ...row, current: first, status: "move" };
    await draw();
    await button(page, "Review move").tap();
    await expect(dialog).toContainText("10:00am");
    await expect(dialog).toContainText("12:00pm");
    await expect(dialog).toContainText("2032");
    await expect(dialog).toContainText("Confirmed time");
    const heading = await dialog.getByRole("heading").boundingBox();
    const close = await button(dialog, "Close").boundingBox();
    expect(close.x).toBeGreaterThanOrEqual(heading.x + heading.width - 1);
    await button(dialog, "Close").focus();
    await shot(page, "copy-review");
    await button(dialog, "Move busy time").tap();
    await expect(region).toContainText("Copy moved.");
    await expect(region.getByText("Copied", { exact: true })).toBeVisible();
    row = { ...row, status: "remove", current: null };
    await draw();
    await button(page, "Review removal").tap();
    await button(dialog, "Remove copy").tap();
    await expect(region).toContainText("No upcoming times to copy.");
    expect(writes.map((w) => w.body.action)).toEqual(["add", "add", "move", "remove"]);
    row = { ...initial, status: "forget" };
    await draw();
    await button(page, "Review change").tap();
    await expect(dialog).toContainText("duplicate");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(4);
  } finally {
    await page.context().close();
  }
}
