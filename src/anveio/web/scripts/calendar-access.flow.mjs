import { expect } from "@playwright/test";
export async function accessFlow({ hostPage, url, button, label, shot }) {
  const context = await hostPage
    .context()
    .browser()
    .newContext({
      viewport: { width: 1280, height: 820 },
      colorScheme: "dark",
      serviceWorkers: "block",
    });
  // A synthetic HTTPS origin for the UI only. No DNS or external access. The
  // real session handler is covered separately in calendar-session.cases.mjs.
  const site = "https://calendar.example.test";
  const token = "synthetic-test-input-".repeat(2);
  const local = new URL(url).origin;
  const errors = [];
  const methods = [];
  let active = false;
  try {
    await context.route("**/*", async (route) => {
      const req = route.request();
      const { origin, pathname, search } = new URL(req.url());
      if (origin !== site) {
        errors.push("external");
        return route.abort();
      }
      const method = req.method();
      const headers = req.headers();
      if (pathname === "/calendar/api/v2/session") {
        methods.push(method);
        if (method !== "GET") {
          const actual = await req.allHeaders();
          if (actual.origin !== site) errors.push("session origin");
          if (actual.referer && actual.referer !== site + "/") errors.push("session referrer");
        }
        if (headers["x-anveio-workspace"] !== "owner") errors.push("marker");
        if (method === "POST") {
          if (req.postData()) errors.push("token body");
          if (headers.authorization !== "Bearer " + token)
            return route.fulfill({
              status: 401,
              json: { status: "error", error: { message: "Check the organizer access token." } },
            });
          active = true;
        }
        if (method === "DELETE") active = false;
        return route.fulfill({
          json: {
            status: "success",
            data: active
              ? {
                  authenticated: true,
                  expiresAt: new Date(Date.now() + 28800000).toISOString(),
                  idleUntil: new Date(Date.now() + 1800000).toISOString(),
                }
              : { authenticated: false },
          },
        });
      }
      if (headers.authorization) errors.push("unexpected bearer");
      const api = pathname.startsWith("/calendar/api/v2/");
      if (method !== "GET" || (api && (!active || headers["x-anveio-workspace"] !== "owner"))) {
        errors.push("unexpected access");
        return route.abort();
      }
      const response = await hostPage.request.get(local + pathname + search, {
        headers: api ? { "x-anveio-workspace": "local" } : {},
        maxRedirects: 0,
      });
      return route.fulfill({ response });
    });
    const h = await context.newPage();
    h.setDefaultTimeout(15000);
    h.on("pageerror", (e) => errors.push(e.message));
    await h.goto(site + "/calendar");
    await expect(label(h, "Organizer access token")).toHaveAttribute("type", "password");
    await expect(h.getByRole("heading", { name: "Sign in to Calendar" })).toBeVisible();
    await label(h, "Organizer access token").fill("incomplete");
    await button(h, "Sign in").click();
    await expect(h.getByRole("alert")).toContainText("Check the organizer");
    expect(methods).not.toContain("POST");
    await label(h, "Organizer access token").fill("other-test-value-".repeat(2));
    await button(h, "Sign in").click();
    await expect.poll(() => methods.includes("POST")).toBeTruthy();
    await expect(h.getByRole("alert")).toContainText("Check the organizer");
    await expect(label(h, "Organizer access token")).toHaveValue("");
    await label(h, "Organizer access token").fill(token);
    await button(h, "Sign in").click();
    await expect(label(h, "Meeting title")).toBeVisible();
    expect(
      await h.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, location.href, document.cookie]),
      ),
    ).not.toContain(token);
    const second = await context.newPage();
    second.setDefaultTimeout(15000);
    await second.setViewportSize({ width: 390, height: 844 });
    await second.goto(site + "/calendar");
    await expect(label(second, "Meeting title")).toBeVisible();
    await button(h, "Sign out").click();
    await expect(button(h, "Sign in")).toBeVisible();
    await expect(button(second, "Sign in")).toBeVisible();
    expect(methods.filter((m) => m === "DELETE")).toHaveLength(1);
    await shot(second, "owner-auth-mobile");
    await shot(h, "owner-auth");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
  console.log(
    "Passed the organizer sign-in form, token handling and cross-tab sign-out against a local UI fixture.",
  );
}
