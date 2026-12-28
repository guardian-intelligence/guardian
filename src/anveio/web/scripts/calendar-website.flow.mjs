import { expect } from "@playwright/test";
export async function websiteFlow({ hostPage, url, button, label, shot }) {
  const { createServer } = await import("node:http");
  const { once } = await import("node:events");
  const title = "Meet the studio";
  const response = await hostPage.request.post(url + "/api/v2/event-types", {
    headers: { "x-anveio-workspace": "local" },
    data: { title, slug: "meet-the-studio", lengthInMinutes: 20, windowDays: 100 },
  });
  expect(response.status()).toBe(201);
  await hostPage.goto(url + "/links");
  await button(hostPage, "Options for " + title).click();
  await button(hostPage, "Embed").click();
  await shot(hostPage, "embed-options");
  const snippets = [];
  for (const [name, text] of [
    ["Inline embed", "Studio"],
    ["Floating pop-up button", "Book in corner"],
    ["Pop up via element click", 'Book "now" <test>'],
  ]) {
    await hostPage.getByRole("button", { name }).click();
    await label(hostPage, name === "Inline embed" ? "Frame title" : "Button label").fill(text);
    await hostPage.getByRole("combobox", { name: "Theme", exact: true }).selectOption("light");
    if (name === "Floating pop-up button") {
      await hostPage
        .getByRole("combobox", { name: "Button position", exact: true })
        .selectOption("left");
      await button(hostPage, "Show preview").click();
      await expect(
        hostPage.frameLocator('iframe[title="Booking preview"]').locator(".av-slot").first(),
      ).toBeVisible();
      await shot(hostPage, "embed-code");
    }
    snippets.push(
      await hostPage.getByRole("textbox", { name: "Website code", exact: true }).inputValue(),
    );
    await button(hostPage, "Embed options").click();
  }
  expect(snippets[2]).toContain("&lt;test&gt;");
  const origin = new URL(url).origin;
  const server = createServer((request, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      '<!doctype html><html lang="en"><title>Local embed host</title><style>body{padding:32px;background:#eee;font:18px system-ui}button{font:inherit}</style><script>window.messages=[];window.signals=[];window.addEventListener("message",e=>messages.push(e.data));for(const s of ["ready","opened","closed","selected","confirmed","requested","cancelled","rescheduled"])document.addEventListener("anveio:"+s,()=>window.signals.push(s));</script><main><h1>Studio hours</h1>' +
        snippets.join("") +
        '<div id="program"></div><iframe id="forbidden" title="Host" src="' +
        url +
        '/bookings?embed=1"></iframe></main></html>',
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "http://127.0.0.1:" + server.address().port;
  const other = await hostPage
    .context()
    .browser()
    .newContext({ viewport: { width: 1280, height: 950 }, colorScheme: "dark" });
  const bugs = [];
  try {
    await other.route("**/*", (route) => {
      if (
        new URL(route.request().url()).pathname.startsWith("/calendar/api/") &&
        route
          .request()
          .frame()
          .url()
          .startsWith(url + "/bookings")
      )
        bugs.push("Framed organizer requested data");
      if (![origin, host].includes(new URL(route.request().url()).origin)) {
        bugs.push("External request");
        return route.abort();
      }
      return route.continue();
    });
    const page = await other.newPage();
    page.on("pageerror", (e) => bugs.push(e.message));
    // A blocked frame has no queryable document in Firefox. WebKit can
    // still run a Playwright init script on the empty error document.
    // Report an actual app mount, with the allowed guest frame as a control.
    await page.addInitScript((host) => {
      if (window.parent === window || !location.pathname.startsWith("/calendar/")) return;
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".av-calendar")) return;
        observer.disconnect();
        window.parent.postMessage(
          location.pathname === "/calendar/bookings"
            ? "organizer-frame-mounted"
            : "guest-frame-mounted",
          host,
        );
      });
      observer.observe(document, { childList: true, subtree: true });
    }, host);
    page.setDefaultTimeout(15000);
    await page.goto(host);
    const inline = page.frameLocator('[data-display="inline"] iframe');
    await expect(inline.locator(".av-slot").first()).toBeVisible({ timeout: 15000 });
    await expect(inline.locator(".av-calendar")).toHaveAttribute("data-appearance", "light");
    // The browser now rejects the organizer frame before any app code runs.
    const forbidden = await other.request.get(url + "/bookings?embed=1");
    expect(forbidden.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    await expect(page.locator("#forbidden")).toHaveCount(1);
    await expect(page.locator("iframe[title=Studio]")).toHaveCount(1);
    await expect
      .poll(() => page.locator("iframe[title=Studio]").evaluate((el) => el.style.height))
      .not.toBe("680px");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await button(page, 'Book "now" <test>').click();
    const popup = page.frameLocator("dialog[open] iframe");
    await expect(popup.locator(".av-slot").first()).toBeVisible();
    await button(page, "Close calendar").click();
    await button(page, "Book in corner").click();
    await expect(popup.locator(".av-slot").first()).toBeVisible();
    // Finish the negative framing test before inspecting the real example.
    // WebKit keeps a blank browser error document at the rejected URL.
    const observed = await page.evaluate(() => window.messages);
    expect(observed).toContain("guest-frame-mounted");
    expect(observed).not.toContain("organizer-frame-mounted");
    expect(bugs).toEqual([]);
    await page.locator("#forbidden").evaluate((frame) => frame.remove());
    await shot(page, "embed-example");
    await button(page, "Close calendar").click();
    await page.evaluate((url) => {
      const mount = window.AnveioCalendar.mount;
      const root = document.querySelector("#program");
      window.program = mount(root, {
        url,
        prefill: { name: "Example visitor", email: "visitor@example.test" },
      });
      window.AnveioCalendar.scan();
      window.postMessage({ channel: "anveio.calendar/v1", event: "confirmed" }, location.origin);
    }, url + "/p/anveio/meet-the-studio");
    const description = page.locator(
      'head script#anveio-calendar-instructions[type="text/markdown"]',
    );
    await expect(description).toHaveCount(1);
    const guidance = await description.textContent();
    expect(guidance.match(/meet-the-studio\.md/g)).toHaveLength(1);
    expect(guidance).not.toMatch(/visitor@example|Example visitor|prefill|parentOrigin|[?]/);
    const form = page.frameLocator("#program iframe");
    await form.locator(".av-slot").first().click();
    await expect(label(form, "Your name *")).toHaveValue("Example visitor");
    await expect(label(form, "Email address *")).toHaveValue("visitor@example.test");
    expect(await page.evaluate(() => window.signals)).not.toContain("confirmed");
    await button(form, "Confirm").click();
    await expect(form.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.signals.filter((s) => s === "confirmed").length))
      .toBe(1);
    await button(form, "Cancel booking").click();
    await button(form, "Yes, cancel").click();
    await expect.poll(() => page.evaluate(() => window.signals)).toContain("cancelled");
    const log = await page.evaluate(() => ({ signals: window.signals, messages: window.messages }));
    expect(log.messages).toContain("guest-frame-mounted");
    expect(log.messages).not.toContain("organizer-frame-mounted");
    expect(log.signals).toEqual(
      expect.arrayContaining(["ready", "opened", "closed", "selected", "confirmed", "cancelled"]),
    );
    expect(JSON.stringify(log.messages)).not.toMatch(/@|visitor|receipt|booking#|[0-9a-f]{8}-/);
    await page.evaluate(() => window.program.destroy());
    await expect(page.locator("#program iframe")).toHaveCount(0);
    expect(await description.textContent()).toBe(guidance);
    expect(bugs).toEqual([]);
    console.log(
      "Passed website code on a second origin, display modes, prefill, messages, framing guard and cleanup.",
    );
  } finally {
    await other.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
