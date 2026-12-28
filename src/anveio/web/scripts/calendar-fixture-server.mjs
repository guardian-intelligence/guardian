// This process serves only a private copy of the build and synthetic data.
// A killed runner cannot execute its finally block. Node closes the IPC
// channel even in that case, so the fixture can still stop and remove its files.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.channel || process.env.NITRO_HOST !== "127.0.0.1") {
  throw new Error("Run calendar-e2e.mjs to start the test server.");
}
for (const event of ["disconnect", "SIGINT", "SIGTERM", "SIGHUP"])
  process.once(event, () => process.exit(0));
process.channel.unref();
if (!process.connected) process.exit(0);

const dir = mkdtempSync(join(tmpdir(), "anveio-calendar-"));
process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
process.env.ANVEIO_CALENDAR_LOCAL_DB = join(dir, "test.sqlite");
cpSync(new URL("../.output/", import.meta.url), join(dir, "build"), { recursive: true });
await import(pathToFileURL(join(dir, "build/server/index.mjs")).href);
