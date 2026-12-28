import { expect, webkit, firefox } from "@playwright/test";

// Delay real local requests until three separate guest sessions have all
// pressed Confirm. Every response comes from the same production build.
// The packaged mixed-engine check runs once in addition to each solo suite.
export async function raceFlow({ hostPage: h, button, label, url, visit, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const extra = [],
    guests = [];
  const names = ["Amber", "Sage", "River"];
  const mixed = process.env.CALENDAR_MIXED === "1";
  const gate = Promise.withResolvers();
  let sent = 0;
  const start = new Date(Date.now() + 1031 * 86400000);
  start.setUTCHours(16, 8, 0, 0);
  const options = names.map((_, i) => new Date(+start + i * 75 * 60000).toISOString());
  const response = await h.request.post(api + "invites", {
    headers,
    data: {
      title: "One conversation",
      options,
      timeZone: "UTC",
      lengthInMinutes: 30,
      holdOptions: true,
    },
  });
  expect(response.status()).toBe(201);
  const invite = (await response.json()).data;
  const address = url + "/i/" + invite.id;
  const endpoint = api + "bookings";
  try {
    if (mixed)
      for (const engine of [webkit, firefox]) extra.push(await engine.launch({ headless: true }));
    for (const [i, zone] of ["America/New_York", "Europe/London", "Asia/Kathmandu"].entries()) {
      const page = await visit(
        i === 1 ? 1280 : 375,
        810,
        zone,
        i === 1 ? "dark" : "light",
        i !== 1,
        "en-US",
        extra[i - 1],
      );
      guests.push(page);
      await page.route(endpoint, async (route) => {
        if (route.request().method() === "POST") {
          if (++sent === 3) gate.resolve();
          await gate.promise;
        }
        return route.fallback();
      });
    }
    await Promise.all(
      guests.map(async (p) => {
        await p.goto(address);
        await expect(p.locator(".av-slot")).toHaveCount(3);
      }),
    );
    await Promise.all(
      guests.map(async (p, i) => {
        await p.locator(".av-slot").nth(i).click();
        await label(p, "Your name *").fill(names[i]);
        await label(p, "Email address *").fill(names[i].toLowerCase() + "@example.test");
        await label(p, "Additional notes").fill("Private note " + i);
      }),
    );
    const saved = await Promise.all(
      guests.map(async (p) => {
        const result = p.waitForResponse(
          (r) => r.url() === endpoint && r.request().method() === "POST",
          { timeout: 19000 },
        );
        await button(p, "Confirm").click();
        const r = await result;
        return { status: r.status(), body: r.status() === 201 ? undefined : await r.json() };
      }),
    );
    expect(sent).toBe(3);
    expect(saved.map((row) => row.status).sort((a, b) => a - b)).toEqual([201, 410, 410]);
    const winner = saved.findIndex((r) => r.status === 201);
    await expect(guests[winner].getByRole("heading", { name: "You’re booked" })).toBeVisible();
    const privateUrl = new URL(guests[winner].url());
    const proof = privateUrl.hash.slice(1);
    expect(proof).toBeTruthy();
    const booked = (
      await (
        await guests[winner].request.get(api + "guest", { headers: { "x-anveio-booking": proof } })
      ).json()
    ).data;
    expect(booked.receiptId).toBe(proof);
    expect(booked.start).toBe(options[winner]);
    const current = (
      await (await h.request.get(api + "invites/" + invite.id + "/status", { headers })).json()
    ).data;
    expect(current).toMatchObject({
      state: "accepted",
      options: [],
      booking: { uid: booked.uid, name: names[winner], start: options[winner] },
    });
    const list = await h.request.post(api + "workspace/bookings", {
      headers,
      data: { view: "list", searchTerm: "One conversation" },
    });
    expect((await list.json()).data.total).toBe(1);
    let sampled = false;
    for (const [i, page] of guests.entries()) {
      if (i === winner) continue;
      expect(saved[i].body.error.code).toBe("used");
      expect(JSON.stringify(saved[i].body)).not.toContain(booked.receiptId);
      expect(page.url()).toBe(address);
      await expect(page.getByText(/already been accepted|link is closed/i).first()).toBeVisible();
      if (!sampled) {
        await shot(page, "claimed-elsewhere");
        sampled = true;
      }
      await expect(page.getByRole("heading", { name: "This link is closed" })).toBeFocused();
      await expect(button(page, "Confirm")).toHaveCount(0);
      await expect(label(page, "Email address *")).toHaveCount(0);
      await expect(page.getByRole("timer")).toHaveCount(0);
      const local = await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, document.body.innerText]),
      );
      expect(local).not.toMatch(/anveio\.calendar\.(claim|hold)/);
      for (const privateValue of [
        booked.receiptId,
        booked.attendee.email,
        booked.attendee.name,
        "Private note " + winner,
      ])
        expect(local).not.toContain(privateValue);
      await page.reload();
      await expect(page.getByRole("heading", { name: "This link is closed" })).toBeVisible();
      await expect(page.locator(".av-slot")).toHaveCount(0);
    }
    console.log(
      "Passed simultaneous confirmation of three options in " +
        (mixed ? "Chromium, WebKit and Firefox" : "three isolated sessions") +
        ", one booking, one private receipt and two closed forms.",
    );
  } finally {
    gate.resolve();
    for (const page of guests) await page.context().close();
    for (const browser of extra) await browser.close();
  }
}
