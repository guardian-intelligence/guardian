import { expect } from "@playwright/test";
export async function switchFlow({ hostPage, visit, url, button, label, shot, drop }) {
  const api = url + "/api/v2/";
  const holds = api + "slots/reservations";
  const headers = { "x-anveio-workspace": "local" };
  const date = new Date(Date.now() + 1008 * 86400000);
  date.setUTCHours(17, 15, 0, 0);
  const options = [0, 15, 90].map((m) => new Date(+date + m * 60000).toISOString());
  const invite = await hostPage.request.post(api + "invites", {
    headers,
    data: { title: "Two times in one tab", timeZone: "UTC", lengthInMinutes: 30, options },
  });
  expect(invite.status()).toBe(201);
  const id = (await invite.json()).data.id;
  const suggested = (t) =>
    url + "/i/" + id + "?slot=" + encodeURIComponent(t) + "&cal.tz=Asia%2FKathmandu";
  const phone = await visit(360, 780, "America/Los_Angeles", "light", true);
  const writes = [];
  phone.on("request", (req) => {
    if (req.url().startsWith(holds) && req.method() !== "GET") writes.push(req.method());
  });
  const confirm = button(phone, "Confirm");
  const compare = phone.getByRole("heading", { name: "Which time would you like?" });
  try {
    // Simulate a background pre-render without requiring a specific browser
    // speculation API. The real document, requests, server and DB are used.
    await phone.addInitScript(() => {
      if (!new URLSearchParams(location.search).has("previewOnly")) return;
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      Object.defineProperty(document, "prerendering", { value: true, configurable: true });
    });
    await phone.goto(suggested(options[0]) + "&previewOnly=1");
    await expect(phone.locator(".av-slot")).toHaveCount(3);
    await phone.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    expect(writes).toEqual([]);
    const initial = phone.waitForResponse(
      (r) => r.url() === holds && r.request().method() === "POST",
    );
    await phone.evaluate(() => {
      Object.defineProperty(document, "prerendering", { value: false, configurable: true });
      document.dispatchEvent(new Event("prerenderingchange"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const a = (await (await initial).json()).data;
    const path = holds + "/" + a.uid;
    const current = async () => (await (await hostPage.request.get(path)).json()).data;
    await expect(confirm).toBeVisible();
    expect(writes).toEqual(["POST"]);
    expect(a.start).toBe(options[0]);
    await label(phone, "Your name *").fill("Previous answer");
    await phone.goto(suggested(options[1]));
    await expect(compare).toBeVisible();
    await expect(phone.getByText(/Both times are in Asia\/Kathmandu/)).toBeVisible();
    await expect(phone.locator("body")).not.toContainText("Previous answer");
    await shot(phone, "hold-switch");
    await button(phone, "Keep held time").tap();
    await expect(confirm).toBeVisible();
    await expect(label(phone, "Your name *")).toHaveValue("");
    expect((await current()).expiresAt).toBe(a.expiresAt);
    expect(writes).toEqual(["POST"]);
    const occupied = await hostPage.request.post(holds, {
      data: { eventTypeId: id, slotStart: options[2] },
    });
    expect(occupied.status()).toBe(201);
    const peer = (await occupied.json()).data;
    await phone.goto(suggested(options[2]));
    await expect(compare).toBeVisible();
    await button(phone, "Switch time").tap();
    await expect(phone.getByRole("alert")).toBeVisible();
    expect(await current()).toMatchObject({
      start: options[0],
      holdVersion: 1,
      expiresAt: a.expiresAt,
    });
    await shot(phone, "hold-conflict");
    await phone.goto(suggested(options[1]));
    await expect(compare).toBeVisible();
    const lost = drop(phone, path, 1);
    await button(phone, "Switch time").tap();
    await expect(confirm).toBeVisible();
    expect(lost).toHaveLength(1);
    expect(writes).toEqual(["POST", "PATCH", "PATCH"]);
    const changed = await current();
    expect(changed).toMatchObject({ start: options[1], uid: a.uid, holdVersion: 2 });
    // A second tab moved the reservation. The old tab cannot delete it.
    const moved = await hostPage.request.patch(path, {
      headers: { "x-anveio-hold-version": "2" },
      data: { eventTypeId: id, slotStart: options[0] },
    });
    expect(moved.ok()).toBe(true);
    await button(phone, "Back").tap();
    await expect(phone.getByRole("alert")).toContainText("held time changed");
    expect((await current()).holdVersion).toBe(3);
    await phone.reload();
    await expect(compare).toBeVisible();
    await button(phone, "Release and see times").tap();
    await expect(phone.locator(".av-slot")).toHaveCount(2);
    expect((await hostPage.request.get(path)).status()).toBe(404);
    expect((await hostPage.request.get(holds + "/" + peer.uid)).ok()).toBe(true);
    expect(writes).toEqual(["POST", "PATCH", "PATCH", "DELETE", "DELETE"]);
    await phone.locator(".av-slot").last().tap();
    await label(phone, "Your name *").fill("Jordan");
    await label(phone, "Email address *").fill("jordan@example.test");
    await confirm.tap();
    await expect(phone.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    const state = (
      await (await hostPage.request.get(api + "invites/" + id + "/status", { headers })).json()
    ).data;
    expect(state.booking.start).toBe(options[1]);
    expect((await hostPage.request.get(holds + "/" + peer.uid)).status()).toBe(404);
    console.log(
      "Passed simulated prerender, two suggested links, retaining a hold, overlapping move, blocked switch, lost reply, stale release and one acceptance.",
    );
  } finally {
    await phone.context().close();
  }
}
