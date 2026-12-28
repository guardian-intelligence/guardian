// Run just the built app on loopback. The server receives a fresh environment
// without shell credentials, provider configuration or a Nitro socket override.
import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const portable = process.argv.includes("--portable");
const dir = fileURLToPath(
  new URL(portable ? "./data/" : "../../../../.guardian/calendar/", import.meta.url),
);
process.umask(0o077);
const host = "127.0.0.1";
if (process.argv[2] === "--serve") {
  if (
    !process.channel ||
    process.env.NITRO_HOST !== host ||
    process.env.ANVEIO_CALENDAR_LOCAL_DB !== join(dir, "preview.sqlite")
  )
    throw new Error("Start the preview from its launcher.");

  // The terminal can vanish without giving the launcher a chance to stop us.
  // Only this process owns the disposable build. The database must survive it.
  process.once("disconnect", () => process.exit(0));
  process.channel.unref();
  if (!process.connected) process.exit(0);
  // Handle ordinary terminal signals during the synchronous development copy,
  // before Nitro has registered its own shutdown handlers.
  const exitCleanly = () => process.exit(0);
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const signal of signals) process.once(signal, exitCleanly);
  const build = portable
    ? fileURLToPath(new URL("./app/", import.meta.url))
    : mkdtempSync(join(dir, "preview-build-"));
  if (!portable) {
    // A development rebuild can replace .output while a preview is open.
    process.once("exit", () => {
      process.chdir(dir);
      rmSync(build, { recursive: true, force: true });
    });
    cpSync(new URL("../.output/", import.meta.url), build, { recursive: true });
  }
  process.chdir(build);
  await import(pathToFileURL(join(build, "server/index.mjs")).href);
  // Let Nitro handle signals it listens for. Keep a cleanup hook for
  // terminal hangups that would otherwise bypass the exit event.
  for (const signal of signals)
    if (process.listenerCount(signal) > 1) process.off(signal, exitCleanly);
} else {
  await launch();
}

async function launch() {
  const port = Number(process.env.CALENDAR_PORT ?? 4268);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error("Choose a port from 1024–65535.");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const origin = "http://" + host + ":" + port;
  const url = origin + "/calendar";
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const child = fork(new URL(import.meta.url), portable ? ["--serve", "--portable"] : ["--serve"], {
    cwd: dir,
    execArgv: [],
    env: {
      NODE_ENV: "production",
      HOST: host,
      NITRO_HOST: host,
      PORT: String(port),
      NITRO_PORT: String(port),
      ANVEIO_CALENDAR_LOCAL_DB: join(dir, "preview.sqlite"),
      ANVEIO_CALENDAR_LOCAL_ORIGIN: origin,
      ANVEIO_CALENDAR_ZONE: zone,
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => {
      if (!child.killed) child.kill("SIGTERM");
    });
  const result = once(child, "exit");
  const timeout = setTimeout(() => {
    console.error("The local server did not start within 20 seconds.");
    child.kill("SIGTERM");
    process.exitCode = 1;
  }, 20000);
  timeout.unref();
  let started = false;
  for await (const line of createInterface({ input: child.stdout })) {
    if (started || !line.includes("Listening on: " + origin + "/")) {
      if (!line.includes("Listening on:")) console.log(line);
      continue;
    }
    // Only open after our server successfully bound this port. A different
    // process already using it must never receive a preview request.
    clearTimeout(timeout);
    started = true;
    try {
      const res = await fetch(url + "/api/v2/me", {
        redirect: "error",
        headers: { "x-anveio-workspace": "local" },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok || (await res.json()).status !== "success")
        throw new Error("Could not open the local calendar.");
      console.log("Anveio Calendar preview at " + url);
      console.log("Local only. Use test details. Keep this window open. Press Control-C to stop.");
      if (process.platform === "darwin" && process.argv.includes("--open")) {
        const browser = spawn("/usr/bin/open", [url], { stdio: "ignore" });
        browser.once("error", () => console.log("Open the address above in your browser."));
      }
    } catch (error) {
      child.kill("SIGTERM");
      console.error(error.message);
      process.exitCode = 1;
    }
  }
  clearTimeout(timeout);
  const [status, signal] = await result;
  if (!started || status || (signal && !child.killed)) process.exitCode = status || 1;
}
