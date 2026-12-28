import { expect } from "@playwright/test";

// The owner can replace all times, remove the invitation, or release
// related calendar blocks without changing the guest's current choice.
export async function changedFlow({ url, hostPage: h, visit, button, label, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const page = await visit(360, 780, "Europe/Lisbon", "light", true);
  const now = new Date(Date.now() + 1453 * 86400000);
  now.setUTCHours(9, 15, 0, 0);
  const name = label(page, "Your name *");
  const notes = page.getByRole("textbox", { name: "Additional notes", exact: true });
  const email = label(page, "Email address *");
  const submit = button(page, "Confirm");
  const update = page.getByRole("heading", { name: "This invitation changed" });
  const review = button(page, "Review times");
  const receipt = page.getByRole("heading", { name: "You’re booked" });
  const refresh = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const reserve = async (day) => {
    const options = [0, 60, 120].map((m) =>
      new Date(+now + (day * 1440 + m) * 60000).toISOString(),
    );
    const saved = await h.request.post(api + "invites", {
      headers,
      data: {
        title: "Planning call",
        timeZone: "UTC",
        lengthInMinutes: 25,
        options: options.slice(0, 2),
      },
    });
    expect(saved.status()).toBe(201);
    const { id } = (await saved.json()).data;
    const link = url + "/i/" + id;
    const path = api + "invites/" + id;
    const patch = async (data) =>
      expect((await h.request.patch(path, { headers, data })).status()).toBe(200);
    await page.goto(link + "?slot=" + encodeURIComponent(options[0]));
    await name.fill("London Guest");
    await email.fill("guest-edit@example.test");
    await notes.fill("Keep in this tab only");
    return { options, path, patch, id };
  };
  try {
    const a = await reserve(0);
    await a.patch({ options: a.options.slice(1) });
    await refresh();
    await expect(update).toBeFocused({ timeout: 4000 });
    await expect(submit).toHaveCount(0);
    await expect(page.getByRole("timer")).toHaveCount(0);
    await expect(page.getByText(/Keep in this tab only/)).toHaveCount(0);
    await shot(page, "invite-edited-phone");
    await review.tap();
    await expect(page.locator(".av-slot")).toHaveCount(2);
    await expect(button(page, "Clear answers")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose a time" })).toBeFocused();
    await page.locator(".av-slot").first().tap();
    await expect(name).toHaveValue("London Guest");
    await expect(email).toHaveValue("guest-edit@example.test");
    await expect(notes).toHaveValue("Keep in this tab only");
    const storage = await page.evaluate(() =>
      JSON.stringify([location.href, localStorage, sessionStorage]),
    );
    expect(storage).not.toMatch(/London Guest|guest-edit|Keep in this tab/);
    await submit.tap();
    await expect(receipt).toBeVisible();
    const status = await h.request.get(a.path + "/status", { headers });
    expect((await status.json()).data.booking.start).toBe(a.options[1]);

    const b = await reserve(1);
    await b.patch({ organizerName: "A different organizer", options: b.options.slice(1) });
    await submit.tap();
    await expect(update).toBeVisible();
    await expect(page.getByText(/start with a new form/i)).toBeVisible();
    await review.tap();
    await expect(page.locator(".av-slot")).toHaveCount(2);
    await page.locator(".av-slot").first().tap();
    await expect(name).toHaveValue("");
    await expect(email).toHaveValue("");
    await expect(notes).toHaveValue("");

    const c = await reserve(2);
    await c.patch({ holdOptions: false });
    const response = page.waitForResponse((r) => r.url() === api + "i/" + c.id);
    await refresh();
    await response;
    await expect(notes).toHaveValue("Keep in this tab only");
    await submit.tap();
    await expect(receipt).toBeVisible();

    const d = await reserve(3);
    expect((await h.request.delete(d.path, { headers })).ok()).toBe(true);
    await refresh();
    await expect(page.getByRole("heading", { name: "This link is closed" })).toBeFocused();
    await expect(submit).toHaveCount(0);
    const e = await reserve(4);
    await e.patch({ options: e.options.slice(1) });
    await refresh();
    await expect(update).toBeFocused();
    await page.route(api + "i/" + e.id, (r) => r.abort("failed"), { times: 1 });
    await review.tap();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(update).toBeVisible();
    await button(page, "Clear answers and review").tap();
    await expect(page.getByRole("heading", { name: "Choose a time" })).toBeFocused();
    await page.locator(".av-slot").last().tap();
    await expect(name).toHaveValue("");
    await expect(notes).toHaveValue("");

    const f = await reserve(5);
    await f.patch({ options: f.options.slice(1) });
    await refresh();
    await expect(update).toBeFocused();
    await f.patch({ title: "Updated discussion", options: f.options });
    await review.tap();
    await expect(page.getByText(/changed the details again/)).toBeVisible();
    await expect(button(page, "Clear answers and review")).toHaveCount(0);
    await review.tap();
    // The original deep link now points at a valid time again. Require
    // a fresh selection from the new listing before placing a hold.
    await expect(page.locator(".av-slot")).toHaveCount(3);
    await page.locator(".av-slot").first().tap();
    await expect(name).toHaveValue("");
    await expect(notes).toHaveValue("");
    const g = await reserve(6);
    await g.patch({ options: g.options.slice(1) });
    await refresh();
    await expect(update).toBeVisible();
    expect((await h.request.delete(g.path, { headers })).ok()).toBe(true);
    await review.tap();
    await expect(page.getByRole("heading", { name: "This link is closed" })).toBeFocused();
    console.log(
      "Passed replaced times, safe answer reuse, clearing, double edit, lost review, release and removal.",
    );
  } finally {
    await page.context().close();
  }
}
