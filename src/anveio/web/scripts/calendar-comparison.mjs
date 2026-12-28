// Compare names and declared top-level shapes. This is not a compatibility
// verdict. Only use the reviewed, digest-checked public schema. The TSV stores
// the small projection needed for repeatable offline comparisons.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { inventory, reference } from "./calendar-coverage.mjs";

const file = new URL("../../../../docs/calendar/cal-personal.tsv", import.meta.url);
const headings = [
  "operation",
  "method",
  "anveio_path",
  "cal_path",
  "cal_revision",
  "cal_status",
  "anveio_status",
  "shared_inputs",
  "changed_inputs",
  "cal_only_inputs",
  "anveio_only_inputs",
  "shared_data",
  "changed_data",
  "cal_only_data",
  "anveio_only_data",
];
const lexical = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const pattern = (path) => path.replace(/\{[^}]+\}/g, "{}");
function resolve(doc, item) {
  if (!item?.$ref) return item;
  assert.ok(item.$ref.startsWith("#/components/"));
  const part = item.$ref
    .slice(2)
    .split("/")
    .reduce((node, name) => node[name], doc);
  assert.ok(part, item.$ref);
  return part;
}
// Compare the ordinary personal booking, not every hosted response variant.
// Merge declared properties, but don't interpret conditional validation rules.
function record(doc, schema) {
  const def = resolve(doc, schema) ?? {};
  const properties = { ...def.properties },
    required = new Set(def.required);
  for (const member of def.allOf ?? []) {
    const sub = record(doc, member);
    Object.assign(properties, sub.properties);
    for (const key of sub.required) required.add(key);
  }
  if (def.oneOf?.length && !Object.keys(properties).length) return record(doc, def.oneOf[0]);
  return { ...def, properties, required };
}

function type(doc, node) {
  const v = resolve(doc, node);
  if (!v) return "?";
  const options = v.type || v.properties || v.allOf ? undefined : (v.oneOf ?? v.anyOf);
  const kinds = options
    ? options.map((choice) => type(doc, choice))
    : v.type === "array"
      ? [type(doc, v.items) + "[]"]
      : v.type
        ? [v.type + (v.format ? "/" + v.format : "")]
        : v.allOf
          ? [type(doc, v.allOf[0])]
          : v.properties
            ? ["object"]
            : v.const !== undefined
              ? [typeof v.const]
              : ["?"];
  if (v.nullable) kinds.push("null");
  return [...new Set(kinds)].sort(lexical).join("|");
}
function fields(doc, container, prefix = "") {
  const { properties, required } = record(doc, container);
  return Object.entries(properties).map(([key, value]) => [
    prefix + key,
    type(doc, value) + (required.has(key) ? "!" : ""),
  ]);
}
function inspect(doc, op, path) {
  const params = (op.parameters ?? []).map((param) => resolve(doc, param));
  const revision = params.find((p) => p.name === "cal-api-version")?.schema?.default ?? "-";
  const input = [];
  const placeholders = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
  for (const p of params) {
    if (p.in !== "query" && p.in !== "path") continue;
    const name = p.in === "path" ? "path." + (1 + placeholders.indexOf(p.name)) : "query." + p.name;
    assert.notEqual(name, "path.0");
    input.push([name, type(doc, p.schema) + (p.required ? "!" : "")]);
  }
  const body = resolve(doc, op.requestBody)?.content?.["application/json"]?.schema;
  if (body) input.push(["@body", type(doc, body)], ...fields(doc, body, "body."));
  const status = Object.keys(op.responses).find((x) => /^2\d\d$/.test(x));
  assert.ok(status);
  if (resolve(doc, op.responses[status])?.content?.["image/webp"])
    return { revision, status, input: new Map(input), output: new Map([["@body", "image/webp"]]) };
  const response = resolve(doc, op.responses[status])?.content?.["application/json"]?.schema;
  const data = record(doc, response).properties.data;
  const dataDef = resolve(doc, data);
  const payload = dataDef?.type === "array" ? dataDef.items : data;
  // The pinned get-reserved-slot schema makes data point back to its
  // own envelope. Treat that payload as unknown, never assert that
  // "status" and "data" are the actual reservation's fields.
  const recursive = dataDef?.allOf?.some(
    (member) => resolve(doc, member) === resolve(doc, response),
  );
  const output = recursive
    ? [["@data", "recursive"]]
    : data
      ? [["@data", type(doc, data)], ...fields(doc, payload)]
      : [];
  return { revision, status, input: new Map(input), output: new Map(output) };
}

function compare(from, newer) {
  const same = [],
    changed = [],
    removed = [],
    added = [];
  for (const key of [...new Set([...from.keys(), ...newer.keys()])].sort(lexical)) {
    const before = from.get(key),
      after = newer.get(key);
    if (before === after) same.push(key + ":" + before);
    else if (before && after) changed.push(key + ":" + before + "~" + after);
    else (before ? removed : added).push(key + ":" + (before ?? after));
  }
  return [same, changed, removed, added].map((items) => items.join(" ") || "-");
}
function savedFields(row, offset) {
  const entries = new Map();
  // The first three columns of each group include every reference field.
  for (const col of row.slice(offset, offset + 3)) {
    if (col === "-") continue;
    for (const token of col.split(" ")) {
      const [key, value] = token.split(":");
      assert.ok(key && value && !entries.has(key));
      entries.set(key, value.split("~")[0]);
    }
  }
  return entries;
}

export function comparePersonal(doc) {
  const snapshot = reference();
  const pathRows = inventory(snapshot);
  const paths = new Map(pathRows.map(([, method, path]) => [method + " " + pattern(path), path]));
  assert.equal(paths.size, pathRows.length, "Ambiguous Cal path template");
  const write = process.env.CALENDAR_COMPARISON === "write";
  if (write)
    assert.ok(
      snapshot,
      "Set CALENDAR_REFERENCE_OPENAPI to the reviewed snapshot to update the comparison.",
    );
  const prior = write ? null : readFileSync(file, "utf8");
  const rows =
    prior
      ?.trimEnd()
      .split("\n")
      .slice(1)
      .map((line) => line.split("\t")) ?? [];
  const saved = new Map(rows.map((row) => [row[0], row]));
  const results = [];
  for (const [path, ops] of Object.entries(doc.paths))
    for (const [verb, op] of Object.entries(ops)) {
      const method = verb.toUpperCase();
      const name = op.operationId;
      const calPath = paths.get(method + " /v2" + pattern(path));
      const local = inspect(doc, op, path);
      let other = { revision: "-", status: "-", input: new Map(), output: new Map() };
      if (calPath) {
        if (snapshot) other = inspect(snapshot, snapshot.paths[calPath][verb], calPath);
        else {
          const row = saved.get(name);
          assert.equal(row?.[3], calPath, name + " needs a reviewed reference projection");
          other = {
            revision: row[4],
            status: row[5],
            input: savedFields(row, 7),
            output: savedFields(row, 11),
          };
        }
      }
      results.push(
        [
          name,
          method,
          path,
          calPath ?? "-",
          other.revision,
          other.status,
          local.status,
          ...compare(other.input, local.input),
          ...compare(other.output, local.output),
        ].join("\t"),
      );
    }
  const table = [headings.join("\t"), ...results.sort(lexical)].join("\n") + "\n";
  if (write) writeFileSync(file, table);
  else if (prior !== table)
    throw new Error(
      "Personal API comparison changed. Run with CALENDAR_COMPARISON=write and the reviewed Cal schema, then review the TSV diff.",
    );
  return results.length;
}
