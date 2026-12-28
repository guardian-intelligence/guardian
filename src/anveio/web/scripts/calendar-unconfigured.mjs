import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Run a trusted local build with no inherited settings and an empty cwd.
// Check the real HTTP responses without attaching any calendar storage.
const base = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL("../.output", import.meta.url));
const entry = join(base, "server/index.mjs");
assert.ok(existsSync(entry), "Build @guardian/anveio-web first.");
const cwd = mkdtempSync(join(tmpdir(), "anveio-empty-"));
console.log("Unconfigured app", process.version, process.versions.tz);
const host = "127.0.0.1",
  server = createServer().listen(0, host);
await once(server, "listening");
const port = "" + server.address().port;
await new Promise((r) => server.close(r));
const origin = "http://" + host + ":" + port;
const child = spawn(process.execPath, [entry], {
  cwd,
  env: { NODE_ENV: "production", HOST: host, NITRO_HOST: host, PORT: port, NITRO_PORT: port },
  stdio: ["ignore", "ignore", "inherit"],
});
try {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error("Server exited " + child.exitCode);
    try {
      const r = await fetch(origin + "/livez", { signal: AbortSignal.timeout(2000) });
      await r.text();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const nonces = new Set();
  for (const [path, method = "GET", expected = 200] of [
    ["/healthz"],
    ["/livez"],
    ["/"],
    ["/deck", "GET", 308],
    ["/design"],
    ["/calendar"],
    ["/calendar"],
    ["/calendar/new"],
    ["/calendar/booking"],
    ["/calendar/p/example/meeting"],
    ["/calendar/i/00000000-0000-4000-8000-000000000000?name=Privacy-fixture"],
    ["/calendar/embed.js"],
    ["/calendar/api/v2/workspace", "GET", 503],
    ["/calendar/api/v2/invites", "POST", 503],
    ["/calendar/api/v2/bookings", "POST", 503],
    ["/calendar/api/v2/slots", "GET", 503],
  ]) {
    const r = await fetch(origin + path, {
      signal: AbortSignal.timeout(5000),
      method,
      headers: { origin, "x-anveio-workspace": "local", "content-type": "application/json" },
      body: method === "POST" ? "{}" : undefined,
      redirect: "manual",
    });
    const body = await r.text();
    console.log(method, path, r.status, body.length, r.headers.get("cache-control"));

    assert.equal(r.status, expected);
    if (path === "/deck") assert.equal(r.headers.get("location"), "/");
    if (
      path === "/design" ||
      (path.startsWith("/calendar") && r.headers.get("content-type")?.startsWith("text/html"))
    ) {
      const fonts = Array.from(
        body.matchAll(/<link [^>]*href="\/deck\/fonts\/([^"]+)\.woff2"[^>]*>/g),
        (m) => m[1],
      );
      assert.deepEqual(
        fonts.sort(),
        path === "/design"
          ? ["Geist-Variable", "InstrumentSerif-Italic", "NotoSerifDisplay-ExtraCondensedSemiBold"]
          : ["Geist-Variable"],
      );
      if (path !== "/design") {
        assert.match(body, /Loading calendar…/);
        assert.match(r.headers.get("cache-control"), /no-transform/);
        const policy = r.headers.get("content-security-policy");
        assert.match(policy, /connect-src 'self';/);
        const nonce = /script-src 'self' 'nonce-([\w+/]{32})';/.exec(policy)?.[1];
        assert.ok(nonce && !nonces.has(nonce), "Expected a fresh Calendar script nonce");
        nonces.add(nonce);
        const scripts = Array.from(body.matchAll(/<script\b[^>]*>/gi));
        assert.ok(
          scripts.length > 0 && scripts.every(([tag]) => tag.includes('nonce="' + nonce + '"')),
        );
        if (path === "/calendar" || path === "/calendar/new")
          assert.match(policy, /frame-ancestors 'none'/);
        else assert.doesNotMatch(policy, /frame-ancestors 'none'/);
      }
    }
    if (path.startsWith("/calendar")) {
      assert.match(r.headers.get("cache-control"), /private/);
      assert.match(r.headers.get("cache-control"), /no-store/);
      assert.equal(r.headers.get("referrer-policy"), "no-referrer");
      assert.equal(r.headers.get("x-content-type-options"), "nosniff");
      assert.match(r.headers.get("x-robots-tag"), /noindex/);
      assert.ok(!body.includes("Privacy-fixture"));
    }
    if (expected === 503) {
      assert.equal(r.headers.get("set-cookie"), null);
      assert.match(body, /unconfigured/);
      assert.match(r.headers.get("cache-control"), /no-store/);
    }
    assert.ok(!body.includes("ANVEIO_CALENDAR_LOCAL_DB"));
  }
  assert.deepEqual(readdirSync(cwd), []);
  console.log("Verified Anveio pages, disabled calendar storage and private API errors.");
} finally {
  if (child.exitCode === null && child.signalCode === null) {
    const stop = setTimeout(() => child.kill("SIGKILL"), 7000);
    child.kill("SIGTERM");
    await once(child, "exit");
    clearTimeout(stop);
  }
  rmSync(cwd, { recursive: true, force: true });
}
