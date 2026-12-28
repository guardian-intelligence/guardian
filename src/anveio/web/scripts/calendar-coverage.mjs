// Exercise routes against an isolated local store, never the hosted Cal API.
// Store only method, path template and tag. Parameter values and bodies stay out of the report.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../../../../docs/calendar/cal-v2.tsv", import.meta.url));
export function reference() {
  const snapshot = process.env.CALENDAR_REFERENCE_OPENAPI;
  if (!snapshot) return null;
  const raw = readFileSync(snapshot);
  const digest = createHash("sha256").update(raw).digest("hex");
  if (digest !== "42df64bf7ea6ba26b459665e9df6a9b814b8a6e5bbee6b11760ee90f25dcf52f")
    throw new Error("Review the Cal.com OpenAPI revision before replacing the baseline.");
  return JSON.parse(raw);
}
export function inventory(source = reference()) {
  if (!source)
    return readFileSync(file, "utf8")
      .trimEnd()
      .split("\n")
      .slice(1)
      .map((line) => line.split("\t").slice(0, 3));
  const rows = [];
  for (const [path, entry] of Object.entries(source.paths))
    for (const [method, op] of Object.entries(entry))
      if (/^(get|put|post|patch|delete|head|options)$/i.test(method))
        rows.push([op.tags[0], method.toUpperCase(), path]);
  return rows.sort((a, b) => a.join().localeCompare(b.join(), "en"));
}

export function updateInventory(requests) {
  const operations = inventory();
  const seen = new Set();
  for (const request of requests) {
    const [verb, path] = request.split(" ");
    const concrete = path.split("/");
    // Resolve literals before placeholders. In particular /default isn't /{scheduleId}.
    const candidates = operations
      .filter(([, method, template]) => {
        const parts = template.split("/");
        return (
          verb === method &&
          concrete.length === parts.length &&
          parts.every(
            (value, i) => value === concrete[i] || (/^\{.+\}$/.test(value) && !!concrete[i]),
          )
        );
      })
      .sort((a, b) => a[2].split("{").length - b[2].split("{").length);
    if (candidates.length) seen.add(candidates[0]);
  }
  const result =
    [
      "group\tmethod\tcal_path\tlocal_counterpart",
      ...operations.map((row) => [...row, seen.has(row) ? "partial-tested" : "gap"].join("\t")),
    ].join("\n") + "\n";
  if (process.env.CALENDAR_COVERAGE === "write") writeFileSync(file, result);
  else if (result !== readFileSync(file, "utf8"))
    throw new Error(
      "Calendar operation coverage changed. Run the full Calendar API suite with CALENDAR_COVERAGE=write and review the diff.",
    );
}
