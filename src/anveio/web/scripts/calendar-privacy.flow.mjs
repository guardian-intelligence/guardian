import { expect } from "@playwright/test";
export async function privacyFlow({ hostPage, guest, url, button, label }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const one = new Date(Date.now() + 1114 * 86400000);
  one.setUTCHours(7, 22, 0, 0);
  const query = "?name=Privacy-fixture&email=test%40example.test";
  const response = await hostPage.request.post(api + "invites", {
    headers,
    data: {
      title: "An early conversation",
      lengthInMinutes: 22,
      timeZone: "UTC",
      options: [one.toISOString()],
    },
  });
  expect(response.status()).toBe(201);
  const id = (await response.json()).data.id;
  const invite = url + "/i/" + id;
  const reads = [];
  const received = [];
  const listener = (request) =>
    reads.push(
      request.allHeaders().then((h) => ({
        path: new URL(request.url()).pathname,
        method: request.method(),
        type: request.resourceType(),
        referrer: h.referer || "",
      })),
    );
  guest.on("request", listener);
  try {
    for (const page of [url + "/new" + query, invite + query]) {
      const r = await guest.goto(page);
      expect(r.status()).toBe(200);
      received.push(await r.allHeaders());
      if (page.includes("/i/")) await expect(guest.locator(".av-slot").first()).toBeVisible();
      else await expect(label(guest, "Meeting title")).toBeVisible();
    }
    await guest.locator(".av-slot").first().click();
    await label(guest, "Your name *").fill("Casey");
    await label(guest, "Email address *").fill("casey@example.test");
    await button(guest, "Confirm").click();
    await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    const receipt = new URL(guest.url());
    expect(receipt.hash).toMatch(/^#[a-f0-9-]{36}$/);
    const reload = await guest.reload();
    received.push(await reload.allHeaders());
    await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    const requests = await Promise.all(reads);
    expect(requests.some((r) => r.type === "font")).toBe(true);
    expect(requests.some((r) => r.path.endsWith("/bookings") && r.method === "POST")).toBe(true);
    expect(requests.some((r) => r.path.endsWith("/guest") && r.method === "GET")).toBe(true);
    const privateRefs = requests.filter(
      (r) =>
        r.referrer.startsWith(url) ||
        r.referrer.includes(id) ||
        r.referrer.includes(receipt.hash.slice(1)) ||
        r.referrer.includes("Privacy-fixture"),
    );
    expect(privateRefs.map((r) => r.type)).toEqual([]);
    for (const h of received) {
      expect(h["referrer-policy"]).toBe("no-referrer");
      expect(h["cache-control"]).toContain("no-store");
      expect(h["cache-control"]).toContain("private");
      expect(h["x-robots-tag"]).toContain("noindex");
      expect(h["x-content-type-options"]).toBe("nosniff");
    }
    for (const path of [
      url + "/bookings",
      url + "/booking",
      url + "/invitation/" + id,
      invite,
      invite + ".md",
      api + "i/" + id,
      api + "bookings/" + id,
    ]) {
      const r = await guest.request.get(path + query);
      expect(r.headers()["cache-control"]).toContain("no-store");
      expect(r.headers()["referrer-policy"]).toBe("no-referrer");
      expect(await r.text()).not.toContain("Privacy-fixture");
    }
    console.log(
      "Passed privacy headers and referrers through organizer, invitation, booking and receipt reload.",
    );
  } finally {
    guest.off("request", listener);
  }
}
