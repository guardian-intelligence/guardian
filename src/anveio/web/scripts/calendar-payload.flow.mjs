import { expect } from "@playwright/test";
// Optional local benchmark. Use a fresh context and the same request
// interceptor for every sample. No wall-clock thresholds in CI.
async function coldPicker(visit, delayLoad, url, id) {
  for (const owner of [false, true]) {
    const selector = owner
      ? ".av-time-list .av-scroll[aria-busy=false] button:enabled"
      : ".av-slot";
    for (const delay of [0, 85]) {
      const samples = [];
      for (let i = 0; i < 7; i++) {
        const page = owner
          ? await visit(1440, 900, "America/Los_Angeles", "light")
          : await visit(390, 844, "America/New_York", "light", true);
        try {
          if (delay) delayLoad(page, () => new Promise((resolve) => setTimeout(resolve, delay)));
          await page.addInitScript((target) => {
            const observer = new MutationObserver(() => {
              if (!document.querySelector(target)) return;
              observer.disconnect();
              requestAnimationFrame(() => performance.mark("choices"));
            });
            observer.observe(document, { subtree: true, childList: true, attributes: true });
          }, selector);
          await page.goto(owner ? url : url + "/i/" + id);
          await expect(page.locator(selector).first()).toBeVisible();
          await page.waitForFunction(() => performance.getEntriesByName("choices").length > 0);
          samples.push(
            await page.evaluate(() =>
              Math.round(performance.getEntriesByName("choices")[0].startTime),
            ),
          );
        } finally {
          await page.context().close();
        }
      }
      samples.sort((a, b) => a - b);
      console.log(
        "Picker",
        owner ? "organizer" : "guest",
        delay,
        "ms added per request",
        samples.join(" "),
        "median",
        samples[3],
        "ms",
      );
    }
  }
}

export async function payloadFlow({ hostPage, guest, url, delayLoad, visit }) {
  const headers = { "x-anveio-workspace": "local" };
  const start = new Date(Date.now() + 103 * 86400000);
  start.setUTCSeconds(0, 0);
  const res = await hostPage.request.post(url + "/api/v2/invites", {
    headers,
    data: {
      title: "Payload measurement",
      lengthInMinutes: 30,
      options: [start.toISOString()],
      holdOptions: false,
      timeZone: "UTC",
    },
  });
  expect(res.ok()).toBeTruthy();
  const { id } = (await res.json()).data;
  if (process.env.CALENDAR_CASE === "payload" && process.env.CALENDAR_LOAD === "1") {
    try {
      await coldPicker(visit, delayLoad, url, id);
    } finally {
      await hostPage.request.delete(url + "/api/v2/invites/" + id, { headers });
    }
    return;
  }
  const { gzipSync } = await import("node:zlib");
  async function weigh(page, path, visible) {
    const items = new Map();
    const collect = (response) => {
      if (response.request().resourceType() !== "script" || !response.ok()) return;
      items.set(
        response.url(),
        response.body().catch(() => null),
      );
    };
    page.on("response", collect);
    // Stop the application code at the network boundary. The initial
    // document should give a slow connection immediate feedback.
    const gate = Promise.withResolvers();
    let requests = 0;
    let expired = false;
    const timeout = setTimeout(() => {
      expired = true;
      gate.resolve();
    }, 7000);
    delayLoad(page, (request) => {
      if (
        request.resourceType() === "script" &&
        /\/(Booker|Workspace|OneOff)-[\w-]+\.js$/.test(request.url())
      ) {
        requests++;
        return gate.promise;
      }
    });
    try {
      await page.goto(path, { waitUntil: "commit" });
      await expect.poll(() => requests, { timeout: 4500 }).toBeGreaterThan(0);
      await expect(
        page.getByRole("status").filter({ hasText: "Loading calendar…" }),
      ).toBeInViewport();
    } finally {
      clearTimeout(timeout);
      gate.resolve();
      delayLoad(page);
    }
    expect(expired).toBe(false);
    await expect(
      visible.or(page.getByRole("button", { name: "Show Error", exact: true })),
    ).toBeVisible({ timeout: 20000 });
    if (await page.getByRole("button", { name: "Show Error", exact: true }).isVisible()) {
      await page.getByRole("button", { name: "Show Error", exact: true }).click();
      throw Error((await page.locator("body").innerText()).slice(0, 500));
    }
    await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(1);
    await expect(page.getByRole("status").filter({ hasText: "Loading calendar…" })).toHaveCount(0);
    page.off("response", collect);
    const bodies = await Promise.all(items.values());
    expect(bodies.every((x) => x && x.length)).toBeTruthy();
    const total = bodies.reduce((s, x) => s + x.length, 0),
      gzip = bodies.reduce((s, x) => s + gzipSync(x).length, 0);
    console.log(
      "Page JavaScript",
      path === url ? "organizer" : "guest",
      items.size,
      "files",
      total,
      "bytes",
      gzip,
      "gzip bytes",
    );
    return bodies.join("\n");
  }
  const host = await weigh(
    hostPage,
    url,
    hostPage.getByRole("button", { name: "Create link", exact: true }),
  );
  const publicScripts = await weigh(guest, url + "/i/" + id, guest.locator(".av-slot").first());
  for (const js of [host, publicScripts]) {
    expect(js).not.toContain("ProseMirror-selectednode");
    expect(js).not.toContain("Remove formatting");
  }
  expect(host).not.toContain("Co-host drafts");
  expect(publicScripts).not.toContain("Co-host drafts");
  expect(publicScripts).not.toContain("Hold these times");
  await hostPage.request.delete(url + "/api/v2/invites/" + id, { headers });
}
