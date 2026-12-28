// Package an existing trusted Nitro output for an offline local preview.
// Do not copy a development checkout, data, an environment file or node_modules.
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.argv[2])
  throw new Error(
    "Supply a new output directory, then optionally a trusted Nitro build directory.",
  );
const source = process.argv[3]
  ? resolve(process.argv[3])
  : fileURLToPath(new URL("../.output/", import.meta.url));
const out = resolve(process.argv[2]);
const check = (path) => {
  const info = lstatSync(path);
  if (info.isDirectory()) {
    for (const f of readdirSync(path)) {
      if (f.startsWith(".") || f === "node_modules") throw new Error("Unexpected build entry " + f);
      check(join(path, f));
    }
  } else if (!info.isFile() || !/\.(m?js|css|woff2|png|jpg|svg|webm|mp4|txt)$/.test(path)) {
    throw new Error("Unexpected build file " + path);
  }
};
for (const f of ["server", "public"]) check(join(source, f));
for (const f of ["server/index.mjs", "public/calendar/embed.js"])
  if (!existsSync(join(source, f))) throw new Error("Build @guardian/anveio-web first.");
if (out.startsWith(resolve(source) + "/"))
  throw new Error("Choose an output directory outside of the build.");
process.umask(0o077);
mkdirSync(dirname(out), { mode: 0o700, recursive: true });
mkdirSync(out, { mode: 0o700 }); // Never merge with an existing preview or user data.
for (const f of ["server", "public"])
  cpSync(join(source, f), join(out, "app", f), { recursive: true });
writeFileSync(
  join(out, "preview.mjs"),
  readFileSync(new URL("./calendar-local.mjs", import.meta.url)),
);
writeFileSync(
  join(out, "Open Calendar.command"),
  `#!/bin/sh
set -eu
cd "$(dirname "$0")"
runtime="$HOME/.vite-plus/bin/node"
if [ ! -x "$runtime" ]; then runtime=$(command -v node || true); fi
if [ -z "$runtime" ]; then
  echo 'Anveio Calendar needs the Guardian Node.js runtime on this computer.'
  exit 1
fi
exec /usr/bin/env -i HOME="$HOME" PATH="$PATH" CALENDAR_PORT="\${CALENDAR_PORT:-4268}" "$runtime" ./preview.mjs --portable --open
`,
  { mode: 0o700 },
);
console.log("Created a local preview in", out);
console.log("Open Calendar.command on macOS or run node preview.mjs --portable in that directory.");
