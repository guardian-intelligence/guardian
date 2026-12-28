// Run a disposable production-shaped Calendar behind a simulated tenant-root.
// The browser sees HTTPS, but every request is fulfilled through loopback.
// This script cannot load a production owner token, database or provider.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync, statSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const output = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL("../.output/", import.meta.url));
const entry = join(output, "server/index.mjs");
assert.ok(existsSync(entry), "Build @guardian/anveio-web first.");
const host = "127.0.0.1",
  root = "https://anveio.com",
  base = "/calendar/api/v2/";
const tmp = mkdtempSync(join(tmpdir(), "calendar-ingress-"));
const file = join(tmp, "private/appointments.sqlite");
const verifier = join(tmp, "fixture.sha256");
const sample = "calendar-fixture-".repeat(3);
const edge = {
  host: "anveio.com",
  "x-forwarded-host": "anveio.com",
  "x-forwarded-proto": "https",
  "x-forwarded-port": "443",
};
const owner = { "x-anveio-workspace": "owner" };
let app, closed, port, browser;
function call(path, method = "GET", headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host, port, method, path, headers, agent: false, signal: AbortSignal.timeout(8000) },
      (res) => {
        const blocks = [];
        res.on("data", (b) => blocks.push(b));
        res.on("error", reject);
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(blocks) }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
async function start(more = {}) {
  const sock = createServer().listen(0, host);
  await once(sock, "listening");
  port = sock.address().port;
  await new Promise((r) => sock.close(r));
  app = spawn(process.execPath, [entry], {
    cwd: tmp,
    env: {
      HOST: host,
      NITRO_HOST: host,
      PORT: String(port),
      NITRO_PORT: String(port),
      NODE_ENV: "production",
      ANVEIO_CALENDAR_INGRESS: "tenant-root",
      ANVEIO_CALENDAR_SQLITE_FILE: file,
      ANVEIO_CALENDAR_OWNER_SHA256_FILE: verifier,
      ANVEIO_CALENDAR_ZONE: "America/Los_Angeles",
      ...more,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  closed = once(app, "exit");
  for (let n = 0; n < 150; n++) {
    assert.equal(app.exitCode, null);
    try {
      if ((await call("/healthz")).status === 200) return;
    } catch {}
    await wait(60);
  }
  assert.fail("Calendar did not start");
}
async function stop() {
  if (!app) return;
  if (app.exitCode === null && app.signalCode === null) app.kill("SIGTERM");
  const timer = setTimeout(() => app.kill("SIGKILL"), 8000);
  try {
    await closed;
  } finally {
    clearTimeout(timer);
    app = undefined;
  }
}
async function page(width, zone) {
  const context = await browser.newContext({
    viewport: { width, height: 880 },
    timezoneId: zone,
    serviceWorkers: "block",
  });
  await context.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== root) return route.abort();
    const h = await req.allHeaders();
    for (const k of ["connection", "accept-encoding", "content-length", "transfer-encoding"])
      delete h[k];
    const response = await call(
      url.pathname + url.search,
      req.method(),
      { ...h, ...edge },
      req.postDataBuffer(),
    );
    const headers = {};
    for (const [k, v] of Object.entries(response.headers)) {
      if (["connection", "keep-alive", "transfer-encoding", "content-length"].includes(k)) continue;
      headers[k] = Array.isArray(v) ? v.join("\n") : v;
    }
    await route.fulfill({ ...response, headers });
  });
  const screen = await context.newPage();
  screen.setDefaultTimeout(12000);
  return screen;
}
try {
  writeFileSync(verifier, createHash("sha256").update(sample).digest("hex") + "\n", {
    mode: 0o600,
  });
  for (const extra of [
    { ANVEIO_CALENDAR_LOCAL_DB: file, ANVEIO_CALENDAR_LOCAL_ORIGIN: "http://127.0.0.1:4268" },
    { ANVEIO_CALENDAR_INGRESS: "" },
    { ANVEIO_CALENDAR_OWNER_SHA256_FILE: "" },
    { ANVEIO_CALENDAR_DATABASE_URL_FILE: "unexpected" },
    { ANVEIO_CALENDAR_GOOGLE_IDS_FILE: "unexpected" },
  ]) {
    await start(extra);
    assert.equal((await call(base + "health")).status, 503);
    assert.equal(
      (await call(base + "workspace", "GET", { ...edge, "x-anveio-workspace": "local" })).status,
      503,
    );
    await stop();
    assert.ok(!existsSync(file));
  }
  console.log(
    "Rejected mixed storage, provider, local, identity and gateway settings before opening the database.",
  );
  await start();
  assert.equal((await call(base + "health")).status, 200);
  const description = base + "openapi.json";
  const document = await call(description, "GET", { ...edge, "sec-fetch-site": "cross-site" });
  assert.equal(document.status, 200);
  assert.equal(document.headers["set-cookie"], undefined);
  assert.doesNotMatch(document.body.toString(), /LocalPreview|127\.0\.0\.1|calendar-fixture/);
  const spec = JSON.parse(document.body);
  assert.deepEqual(
    spec.servers.map((s) => s.url),
    [root + base.slice(0, -1)],
  );
  assert.deepEqual(spec.paths["/invites"].post.security, [{ OwnerBearer: [] }]);
  assert.equal(Object.values(spec.paths).flatMap(Object.values).length, 110);
  assert.equal(
    (await call(description, "GET", { ...edge, host: "untrusted.example.test" })).status,
    403,
  );
  assert.equal(statSync(join(tmp, "private")).mode & 0o077, 0);
  const login = { ...edge, ...owner, authorization: "Bearer " + sample, origin: root };
  for (const overrides of [
    { host: "bad.example.test" },
    { "x-forwarded-host": "bad.example.test" },
    { "x-forwarded-proto": "http" },
    { "x-forwarded-proto": "https, http" },
    { "x-forwarded-port": "80" },
    { origin: "https://bad.example.test" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const res = await call(base + "session", "POST", { ...login, ...overrides });
    assert.equal(res.status, 403);
    assert.equal(res.headers["set-cookie"], undefined);
  }
  assert.equal(
    (await call(base + "workspace", "GET", { ...edge, "x-anveio-workspace": "local" })).status,
    401,
  );
  assert.equal((await call(base + "session", "GET", owner)).status, 403);
  const anon = await call(base + "session", "GET", { ...edge, ...owner });
  assert.equal(anon.status, 200);
  assert.deepEqual(JSON.parse(anon.body).data, { authenticated: false });
  assert.match(anon.headers["cache-control"], /no-store/);
  console.log(
    "Checked the storage probe, canonical origin and forwarded HTTPS. Preview headers confer no access.",
  );
  browser = await chromium.launch({
    headless: true,
    // Some browser-managed operations bypass Playwright route interception.
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  const hostPage = await page(1410, "America/Los_Angeles");
  const guest = await page(390, "America/New_York");
  const button = (pg, name) => pg.getByRole("button", { name, exact: true });
  const loginPage = await hostPage.goto(root + "/calendar");
  assert.match(loginPage.headers()["content-security-policy"], /frame-ancestors 'none'/);
  await hostPage.getByLabel("Organizer access token").fill(sample);
  await button(hostPage, "Sign in").click();
  await hostPage.getByLabel("Meeting title", { exact: true }).fill("Ingress check");
  const cookies = await hostPage.context().cookies(root + base);
  const session = cookies.find((c) => c.name === "__Secure-anveio-calendar");
  assert.ok(
    session &&
      session.secure &&
      session.httpOnly &&
      session.sameSite === "Strict" &&
      session.path === "/calendar/api/v2",
  );
  const signed = { ...owner, ...edge, cookie: session.name + "=" + session.value };
  for (const t of ["9:00am", "10:30am", "2:00pm"]) await button(hostPage, t).click();
  await button(hostPage, "Create link").click();
  const link = await hostPage.getByLabel("Invitation link", { exact: true }).inputValue();
  assert.match(link, /^https:\/\/anveio\.com\/calendar\/i\/[a-f0-9-]{36}$/);
  const markdown = await call(new URL(link).pathname + ".md", "GET", edge);
  assert.equal(markdown.status, 200);
  assert.match(markdown.body.toString(), /Ingress check/);
  assert.equal(markdown.headers["content-security-policy"], "default-src 'none'; sandbox");
  const offer = await guest.goto(link);
  assert.match(offer.headers()["cache-control"], /no-transform/);
  assert.match(offer.headers()["content-security-policy"], /script-src 'self' 'nonce-/);
  assert.doesNotMatch(offer.headers()["content-security-policy"], /frame-ancestors 'none'/);
  await expect(guest.locator(".av-slot")).toHaveCount(3);
  await guest.locator(".av-slot").nth(1).click();
  await guest.getByLabel("Your name *", { exact: true }).fill("Guest");
  await guest.getByLabel("Email address *", { exact: true }).fill("guest@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  const receipt = guest.url();
  assert.ok(receipt.startsWith(root + "/calendar/booking#"));
  assert.equal((await call(base + "bookings", "GET", edge)).status, 401);
  await stop();
  await start();
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  const list = await call(base + "bookings", "GET", signed);
  assert.equal(JSON.parse(list.body).data.length, 1);
  const privateView = await call(description, "GET", signed);
  assert.equal(privateView.status, 200);
  assert.ok(
    document.body.equals(privateView.body),
    "The API contract must never include live data",
  );
  assert.equal((await call(base + "i/" + link.split("/").pop(), "GET", edge)).status, 410);
  await hostPage.goto(root + "/calendar/apps");
  const openapi = hostPage.getByRole("link", { name: "Download OpenAPI 3.1" });
  await expect(openapi).toHaveAttribute("href", description);
  await expect(openapi).toHaveAttribute("download", "anveio-calendar-v2.json");
  // Test actual downloads against the loopback listener in the connections
  // flow. This origin exists only inside the page request interceptor.
  const preview = await openapi.evaluate(async (link) => {
    const response = await fetch(link.href, { credentials: "omit", redirect: "error" });
    return response.text();
  });
  assert.ok(Buffer.from(preview).equals(document.body));
  await hostPage.reload();
  await button(hostPage, "Sign out").click();
  await expect(hostPage.getByLabel("Organizer access token")).toBeVisible();
  assert.equal((await call(base + "bookings", "GET", signed)).status, 401);
  console.log(
    "Browser sign-in, scoped cookie, three options, canonical link, guest confirmation, restart, private receipt, closed invitation and sign-out passed.",
  );
} finally {
  await browser?.close();
  await stop();
  rmSync(tmp, { recursive: true, force: true });
}
