import { expect } from "@playwright/test";
export async function summaryFlow({ hostPage, url, button, label, drop, shot }) {
  const h = hostPage;
  const paths = [];
  const watch = (r) => {
    if (r.url().startsWith(url + "/api/v2/workspace")) paths.push(r.url().slice(url.length));
  };
  h.on("request", watch);
  const start = new Date(Date.now() + 231 * 86400000);
  start.setUTCSeconds(0, 0);
  const headers = { "x-anveio-workspace": "local" };
  const record = await h.request.post(url + "/api/v2/invites", {
    headers,
    data: {
      title: "Look up a single draft",
      lengthInMinutes: 15,
      options: [start.toISOString()],
      holdOptions: false,
    },
  });
  expect(record.status()).toBe(201);
  const {
    data: { id },
  } = await record.json();
  await h.goto(url);
  await label(h, "Meeting title").fill("Remember when offline");
  await expect(button(h, "Create link")).toBeDisabled();
  expect(new Set(paths)).toEqual(new Set(["/api/v2/workspace?view=composer"]));
  drop(h, url + "/api/v2/workspace?view=composer", 1);
  await h.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(h.getByText(/Couldn’t refresh your calendar/)).toBeVisible();
  await expect(label(h, "Meeting title")).toHaveValue("Remember when offline");
  await button(h, "Retry").click();
  await expect(h.getByText(/Couldn’t refresh your calendar/)).toHaveCount(0);
  await button(h, "Search calendar").click();
  const modal = h.getByRole("dialog");
  const input = label(modal, "Search");
  await expect(input).toBeFocused();
  const top = (await input.boundingBox()).y;
  await input.press("ArrowDown");
  await expect(modal.getByRole("link", { name: "One-off invite" })).toBeFocused();
  await h.keyboard.press("ArrowUp");
  await expect(input).toBeFocused();
  expect(paths).not.toContain("/api/v2/workspace/search");
  await input.fill("nonexistent calendar record");
  await expect(modal.getByText(/No matches/)).toBeVisible();
  await input.press("Escape");
  await expect(button(h, "Search calendar")).toBeFocused();
  await expect(label(h, "Meeting title")).toHaveValue("Remember when offline");
  await h.keyboard.press("Control+k");
  await expect(input).toHaveValue("");
  const look = url + "/api/v2/workspace/search";
  const dropped = drop(h, look, 1);
  await input.fill("look up a single");
  await button(modal, "Retry").click();
  expect(dropped.length).toBe(1);
  const match = modal.getByRole("link", { name: /Look up a single draft/ });
  await expect(match).toBeVisible();
  expect(paths.every((path) => !path.includes("search?"))).toBe(true);
  expect(Math.abs((await input.boundingBox()).y - top)).toBeLessThan(2);
  await shot(h, "quick-search");
  await input.focus();
  await input.press("Enter");
  await expect(label(h, "Meeting title")).toHaveValue("Look up a single draft");
  expect(paths).toContain("/api/v2/workspace/search");
  expect(paths).toContain("/api/v2/workspace?edit=" + id);
  expect(paths).not.toContain("/api/v2/workspace");
  h.off("request", watch);
  await h.request.delete(url + "/api/v2/invites/" + id, { headers });
  console.log(
    "Passed one-off startup, offline refresh, keyboard navigation and search retry with no background directory.",
  );
}
