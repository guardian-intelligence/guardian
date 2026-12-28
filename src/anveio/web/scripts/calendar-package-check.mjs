// Exercise a freshly packaged build from a path containing spaces. Nothing
// here connects to a real calendar or reuses a development database.
import { expect, chromium } from "@playwright/test";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import {
  existsSync,
  mkdtempSync,
  rmSync,
  statSync,
  readdirSync,
  mkdirSync,
  cpSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "calendar-kit-"));
const dest = join(root, "Offline Calendar");
const pack = fileURLToPath(new URL("./calendar-package.mjs", import.meta.url));
const script = fileURLToPath(new URL("./calendar-local.mjs", import.meta.url));
const launch = join(dest, "preview.mjs");
const build = (folder = dest) =>
  spawnSync(process.execPath, [pack, folder, ...process.argv.slice(2)], {
    cwd: root,
    encoding: "utf8",
  });
let connections = 0;
const occupied = createServer((_req, res) => {
  connections++;
  res.end();
}).listen(0, "127.0.0.1");
await once(occupied, "listening");
const port = String(occupied.address().port);
const url = "http://127.0.0.1:" + port + "/calendar";
let instance, browser;
const env = {
  CALENDAR_PORT: port,
  TZ: "America/Los_Angeles",
  NITRO_HOST: "invalid",
  NITRO_UNIX_SOCKET: join(root, "wrong.sock"),
  ANVEIO_CALENDAR_DATABASE_URL_FILE: join(root, "never-read"),
};
async function start(entry = launch, portable = true, command = false) {
  let log = "";
  const child = spawn(
    command ? join(dest, "Open Calendar.command") : process.execPath,
    command ? [] : [entry, ...(portable ? ["--portable"] : [])],
    {
      cwd: root,
      env: { ...env, HOME: root, PATH: dirname(process.execPath) + ":/usr/bin:/bin" },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const result = once(child, "exit");
  instance = { child, result };
  child.stdout.on("data", (s) => (log += s));
  child.stderr.on("data", (s) => (log += s));
  await expect
    .poll(() => log.includes("Anveio Calendar preview at " + url) || child.exitCode !== null, {
      timeout: 15000,
    })
    .toBe(true);
  expect(child.exitCode, log).toBeNull();
}
async function hardStop() {
  if (process.platform === "win32") return stop();
  const { child, result } = instance;
  instance = undefined;
  try {
    // Kill the launcher alone. The server must detect the lost parent on its own.
    child.kill("SIGKILL");
    expect((await result)[1]).toBe("SIGKILL");
    await expect
      .poll(
        async () => {
          const probe = createServer();
          try {
            probe.listen(Number(port), "127.0.0.1");
            await once(probe, "listening");
            return true;
          } catch (error) {
            if (error.code === "EADDRINUSE") return false;
            throw error;
          } finally {
            if (probe.listening) await new Promise((resolve) => probe.close(resolve));
          }
        },
        { timeout: 8000 },
      )
      .toBe(true);
  } catch (error) {
    // Limit failure cleanup to this test's own process group.
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch (cleanup) {
      if (cleanup.code !== "ESRCH") throw cleanup;
    }
    throw error;
  }
}
async function stop() {
  if (!instance) return;
  const { child, result } = instance;
  instance = undefined;
  if (child.exitCode === null) child.kill("SIGTERM");
  expect((await result)[0]).toBe(0);
}
try {
  const first = build();
  expect(first.status, first.stderr).toBe(0);
  expect(build().status).not.toBe(0);
  expect(existsSync(join(dest, "data"))).toBe(false);
  expect(spawnSync("sh", ["-n", join(dest, "Open Calendar.command")]).status).toBe(0);
  const collision = spawnSync(process.execPath, [launch, "--portable"], {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: 10000,
  });
  expect(collision.status).toBe(1);
  expect(collision.stderr).toContain("EADDRINUSE");
  expect(collision.stdout).not.toContain("Anveio Calendar preview at");
  expect(connections).toBe(0);
  expect(existsSync(env.NITRO_UNIX_SOCKET)).toBe(false);
  await new Promise((r) => occupied.close(r));
  await start();
  const db = join(dest, "data/preview.sqlite");
  expect(statSync(db).mode & 0o077).toBe(0);
  browser = await chromium.launch({ headless: true });
  const requests = [];
  const visit = async (timezoneId, width) => {
    const page = await browser.newPage({ timezoneId, viewport: { width, height: 830 } });
    await page.route("**/*", (route) => {
      const req = new URL(route.request().url());
      if (req.origin === new URL(url).origin) return route.continue();
      requests.push(req.origin);
      return route.abort();
    });
    page.setDefaultTimeout(12000);
    return page;
  };
  const organizer = await visit("America/Los_Angeles", 1320),
    visitor = await visit("America/New_York", 390);
  await organizer.goto(url);
  await organizer.getByLabel("Meeting title", { exact: true }).fill("Calendar trial");
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  for (const t of ["9:00am", "10:30am", "2:00pm"]) await button(organizer, t).click();
  await button(organizer, "Create link").click();
  const link = await organizer.getByLabel("Invitation link", { exact: true }).inputValue();
  expect(link.startsWith(url + "/i/")).toBe(true);
  await visitor.goto(link);
  await expect(visitor.locator(".av-slot")).toHaveCount(3);
  await visitor.locator(".av-slot").nth(1).click();
  await visitor.getByLabel("Your name *", { exact: true }).fill("Jamie");
  await visitor.getByLabel("Email address *", { exact: true }).fill("jamie@example.test");
  await button(visitor, "Confirm").click();
  await expect(visitor.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  const receipt = visitor.url();
  expect(receipt.startsWith(url + "/booking#")).toBe(true);
  // Take a consistent online snapshot while the server still has a live WAL.
  // Install it in a second, independently packaged preview with no sidecars.
  const restored = join(root, "Restored Calendar");
  const copy = build(restored);
  expect(copy.status, copy.stderr).toBe(0);
  const data = join(restored, "data");
  mkdirSync(data, { mode: 0o700 });
  expect(statSync(db + "-wal").size).toBeGreaterThan(0);
  const snapshot = join(data, "preview.sqlite");
  const source = new DatabaseSync(db, { readOnly: true });
  try {
    await backup(source, snapshot);
  } finally {
    source.close();
  }
  expect(readdirSync(data)).toEqual(["preview.sqlite"]);
  const check = new DatabaseSync(snapshot, { readOnly: true });
  try {
    expect(check.prepare("PRAGMA integrity_check").get().integrity_check).toBe("ok");
  } finally {
    check.close();
  }
  await hardStop();
  // Run the actual terminal launcher on Linux. The macOS --open action
  // is deliberately left for a human launching a preview.
  await start(launch, true, process.platform === "linux");
  const headers = { "x-anveio-workspace": "local" };
  async function verifyMeeting(page) {
    await page.goto(receipt);
    await page.reload();
    await expect(page.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    const saved = await organizer.request.get(url + "/api/v2/bookings", { headers });
    const records = await saved.json();
    expect(records.data).toHaveLength(1);
    expect(records.data[0].attendee.email).toBe("jamie@example.test");
    const closed = await page.request.get(link.replace("/calendar/i/", "/calendar/api/v2/i/"));
    expect(closed.status()).toBe(410);
    expect(records.data[0].uid).toBeTruthy();
    return records.data[0].uid;
  }
  const booking = await verifyMeeting(visitor);
  await stop();
  await start(join(restored, "preview.mjs"));
  const freshVisitor = await visit("Asia/Kathmandu", 390);
  expect(await verifyMeeting(freshVisitor)).toBe(booking);
  console.log(
    "Restored an online SQLite snapshot to a fresh preview. Same booking and guest receipt, original invitation closed.",
  );
  await browser.close();
  browser = undefined;
  await stop();
  // Exercise the development preview too, using an isolated checkout shape.
  const web = join(root, "development/src/anveio/web");
  mkdirSync(join(web, "scripts"), { recursive: true });
  const standard = join(web, "scripts/calendar-local.mjs");
  cpSync(script, standard);
  cpSync(join(dest, "app"), join(web, ".output"), { recursive: true });
  await start(standard, false);
  const list = await fetch(url + "/api/v2/bookings", { headers });
  expect((await list.json()).data).toEqual([]);
  const workspace = join(root, "development/.guardian/calendar");
  const builds = () => readdirSync(workspace).filter((file) => file.startsWith("preview-build-"));
  expect(builds()).toHaveLength(1);
  await hardStop();
  await expect.poll(builds).toHaveLength(0);
  expect(existsSync(join(workspace, "preview.sqlite"))).toBeTruthy();
  await start(standard, false);
  await stop();
  expect(builds()).toHaveLength(0);
  writeFileSync(join(web, ".output/server/.env"), "refuse unexpected inputs");
  expect(
    spawnSync(process.execPath, [pack, join(root, "unsafe"), join(web, ".output")], {
      cwd: root,
      encoding: "utf8",
    }).status,
  ).toBe(1);
  expect(existsSync(join(root, "unsafe"))).toBe(false);
  expect(requests).toEqual([]);
  expect(existsSync(env.NITRO_UNIX_SOCKET)).toBe(false);
  expect(
    spawnSync(process.execPath, [script], { cwd: root, env: { CALENDAR_PORT: "0" }, timeout: 5000 })
      .status,
  ).toBe(1);
  console.log(
    "Passed standalone and development launch, refused hidden files and port collision, isolated environment, 3 options, one booking, launcher termination and restart, same receipt, closed link and local requests only.",
  );
} finally {
  if (occupied.listening) occupied.close();
  await browser?.close();
  await stop();
  rmSync(root, { force: true, recursive: true });
}
