import { expect } from "@playwright/test";
export async function imagesFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const day = new Date(Date.now() + 104 * 86400000).toISOString().slice(0, 10);
  const api = url + "/api/v2/events",
    headers = { "x-anveio-workspace": "local" };
  const res = await h.request.post(api, {
    headers,
    data: {
      title: "Print workshop",
      timeZone: "UTC",
      startTime: day + "T22:00:00Z",
      endTime: day + "T23:00:00Z",
      schedule: [{ content: "Opening", timeLabel: "First" }],
    },
  });
  expect(res.ok()).toBeTruthy();
  const e = (await res.json()).data;
  await h.goto(url + "/events/" + e.id);
  const file = {
    name: "poster.png",
    mimeType: "image/png",
    buffer: await h.locator(".av-poster").first().screenshot(),
  };
  await button(h, "Event page").click();
  const modal = h.getByRole("dialog");
  await modal.locator('input[aria-label="Upload cover"]').setInputFiles(file);
  await expect(button(modal, "Remove cover")).toBeVisible();
  await button(modal, "Add speaker").click();
  await label(modal, "Speaker name").fill("Alex Doe");
  await label(modal, "Role").fill("Printmaker");
  await modal.locator('input[aria-label="Upload photo"]').setInputFiles(file);
  await expect(button(modal, "Remove photo")).toBeVisible();
  await button(modal, "Add stream").click();
  await label(modal, "Live stream URL").fill("https://example.test/show");
  await modal.getByRole("combobox", { name: "Page background" }).selectOption("aurora");
  await shot(h, "page-editor");
  await button(modal, "Save page").click();
  await expect(modal).toHaveCount(0);
  const saved = (await (await h.request.get(api + "/" + e.id, { headers })).json()).data;
  const origin = new URL(url).origin;
  const paths = [saved.cover.coverImageUrl, saved.lineup.people[0].avatarUrl];
  for (const path of paths) expect((await guest.request.get(origin + path)).status()).toBe(404);
  await button(h, "Open registration").click();
  await expect(button(h, "Copy event link")).toBeVisible();
  await guest.goto(url + "/e/" + e.slug);
  await expect(guest.getByText("Alex Doe")).toBeVisible();
  await expect(guest.getByRole("link", { name: /Watch live/ })).toHaveAttribute(
    "href",
    "https://example.test/show",
  );
  for (const path of paths)
    await expect(guest.locator('img[src="' + path + '"]').first()).toHaveJSProperty(
      "complete",
      true,
    );
  for (const path of paths) expect((await guest.request.get(origin + path)).status()).toBe(200);
  await shot(guest, "event-lineup-mobile");
  await button(h, "Event page").click();
  await button(modal, "Remove cover").click();
  await expect(button(modal, "Remove cover")).toHaveCount(0);
  expect((await guest.request.get(origin + paths[0])).status()).toBe(404);
  console.log("Passed image upload, draft privacy, guest cover, lineup, stream and cover removal.");
}
