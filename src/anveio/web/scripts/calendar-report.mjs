// Emit an offline, searchable snapshot. Read only the checked-in feature
// table and API contracts. Never open a calendar database or request a URL.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (file) =>
  readFileSync(new URL("../../../../docs/calendar/" + file, import.meta.url), "utf8");
function table(file) {
  const [header, ...lines] = read(file).trim().split(/\r?\n/);
  const columns = header.split("\t");
  return lines.map((line) => {
    const cells = line.split("\t");
    assert.equal(cells.length, columns.length, file + " contains an invalid row");
    return Object.fromEntries(columns.map((k, i) => [k, cells[i]]));
  });
}
const key = (method, path) => method + " " + path;
const product = read("README.md")
  .split("## Product ledger")[1]
  .split("## Verification")[0]
  .split(/\r?\n/)
  .filter((line) => line.startsWith("|"))
  .slice(2)
  .map((line) => {
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) =>
        cell
          .trim()
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
          .replace(/\*\*|\x60/g, ""),
      );
    assert.equal(cells.length, 4, "Check the product ledger table");
    return cells;
  });
const reference = table("cal-v2.tsv");
const comparison = table("cal-personal.tsv");
const openapi = JSON.parse(read("anveio-v2.json"));
const api = comparison.map((row) => {
  const spec = openapi.paths[row.anveio_path][row.method.toLowerCase()];
  assert.equal(spec.operationId, row.operation);
  assert.ok(spec.responses[row.anveio_status]);
  if (row.cal_path !== "-")
    assert.ok(reference.some((r) => r.cal_path === row.cal_path && r.method === row.method));
  return {
    ...row,
    summary: spec.summary,
    group: spec.tags[0],
    access: spec.security.flatMap((s) => Object.keys(s)).join(" or ") || "Public",
  };
});
assert.equal(
  new Set(api.map((r) => r.operation)).size,
  Object.values(openapi.paths).reduce((s, p) => s + Object.keys(p).length, 0),
);
assert.equal(new Set(reference.map((r) => key(r.method, r.cal_path))).size, reference.length);
assert.ok(reference.every((r) => ["gap", "partial-tested"].includes(r.local_counterpart)));
const steps = [
  "checkTimes",
  "createInvite",
  "getOffer",
  "reserve",
  "book",
  "getReceipt",
  "getInviteStatus",
];
for (const id of steps) assert.ok(api.some((r) => r.operation === id));
const priorities = [
  "One-off invitations",
  "Find times",
  "Week picker",
  "Guest preview",
  "Sharing",
  "One-off status",
  "Guest alternatives on a one-off",
  "Competing acceptances",
  "Guest receipt recovery",
  "Replacing times during a guest visit",
  "One-off replacements",
  "Rescheduling and cancellation",
];
for (const name of priorities) assert.ok(product.some(([title]) => title === name));
const data = JSON.stringify({ product, reference, api, steps, priorities }).replaceAll(
  "<",
  "\\u003c",
);

function browse({ product, reference, api, steps, priorities }) {
  const $ = (s) => document.querySelector(s);
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const search = $("#search"),
    select = $("#scope"),
    out = $("#results");
  let tab = 0;
  const sections = [product, api, reference];
  const messages = [
    "Open any area to compare what works locally, the test evidence and the remaining limits. These are recorded checks for a single organizer.",
    "Paths follow /calendar/api/v2. The local suite exercises each operation. A matching Cal.com path does not establish compatible fields, permissions or behavior.",
    "Pinned public Cal.com v2 inventory, including team and deprecated APIs. A tested counterpart means a matching method and path succeeded locally. Hosted behavior and response compatibility remain separate questions.",
  ];
  const modes = [
    ["All product areas", "One-off workflow"],
    [
      "All personal operations",
      "One-off workflow",
      "Matching method and path",
      "Anveio-specific path",
    ],
    ["All reference operations", "Tested counterpart", "No tested counterpart"],
  ];
  const searchable = sections.map((rows) =>
    rows.map((row) => Object.values(row).join(" ").toLowerCase()),
  );
  const brief = (root, k, v) => {
    if (!v || v === "-") return;
    const div = node("div");
    div.append(node("h2", k));
    if (k.startsWith("Request") || k.startsWith("Success data")) {
      const fields = node("div", undefined, "fields");
      for (const term of v.split(" ")) fields.append(node("code", term));
      div.append(fields);
    } else div.append(node("p", v));
    root.append(div);
  };
  const disclosure = (parts, information) => {
    const details = node("details"),
      s = node("summary");
    s.append(...parts);
    details.append(s, information);
    return details;
  };
  function feature([title, local, verified, gap]) {
    const body = node("div", undefined, "body");
    brief(body, "What works", local);
    brief(body, "Test evidence", verified);
    brief(body, "Remaining limits", gap);
    return disclosure([node("strong", title), node("span", gap, "preview")], body);
  }
  function personal(r) {
    const body = node("div", undefined, "body");
    brief(
      body,
      "Anveio",
      r.operation + " · " + r.group + " · HTTP " + r.anveio_status + " · " + r.access,
    );
    if (r.cal_path !== "-")
      brief(
        body,
        "Cal.com",
        r.method +
          " " +
          r.cal_path +
          " · HTTP " +
          r.cal_status +
          (r.cal_revision !== "-" ? " · " + r.cal_revision : ""),
      );
    for (const [field, title] of [
      ["inputs", "Request"],
      ["data", "Success data"],
    ]) {
      for (const [prefix, n] of [
        ["shared", "Same name and type"],
        ["changed", "Different declaration"],
        ["anveio_only", "Anveio only"],
        ["cal_only", "Cal.com only"],
      ]) {
        brief(body, title + (r.cal_path === "-" ? "" : " · " + n), r[prefix + "_" + field]);
      }
    }
    const intro = node("div");
    intro.append(node("strong", r.summary), node("code", r.method + " " + r.anveio_path));
    return disclosure(
      [intro, node("span", r.cal_path === "-" ? "Anveio path" : "Path matches", "badge")],
      body,
    );
  }
  function cal(r) {
    const entry = node("article"),
      intro = node("div");
    intro.append(node("strong", r.group), node("code", r.method + " " + r.cal_path));
    const link = api.find((op) => op.method === r.method && op.cal_path === r.cal_path);
    const hit = r.local_counterpart === "partial-tested";
    const status = node(
      "span",
      hit ? "Tested counterpart" : "No tested counterpart",
      hit ? "badge" : "badge gap",
    );
    if (link) {
      const go = node("button", "Compare " + link.operation);
      go.onclick = () => {
        switchTo(1);
        search.value = '"' + link.operation + '"';
        render();
        const target = [...out.children].find((el) => el.dataset.operation === link.operation);
        if (target) {
          target.open = true;
          updateToggle();
          target.querySelector("summary").focus();
        }
      };
      intro.append(go);
    }
    entry.append(intro, status);
    return entry;
  }
  function render() {
    const query = search.value.trim().toLowerCase().split(/\s+/);
    const exact = tab === 1 && search.value.trim().match(/^"([^"]+)"$/);
    const mode = select.selectedIndex,
      rows = sections[tab],
      fragment = document.createDocumentFragment();
    const list = rows.filter((r, i) => {
      if (
        exact
          ? r.operation.toLowerCase() !== exact[1].toLowerCase()
          : !query.every((t) => searchable[tab][i].includes(t))
      )
        return false;
      if (!mode) return true;
      if (!tab) return priorities.includes(r[0]);
      if (tab === 1)
        return mode === 1
          ? steps.includes(r.operation)
          : mode === 2
            ? r.cal_path !== "-"
            : r.cal_path === "-";
      return r.local_counterpart === (mode === 1 ? "partial-tested" : "gap");
    });
    if (tab === 0 || tab === 1) {
      const rank = (r) => {
        const n = tab ? steps.indexOf(r.operation) : priorities.indexOf(r[0]);
        return n < 0 ? 999 : n;
      };
      list.sort((a, b) => rank(a) - rank(b));
    }
    for (const r of list) {
      const el = [feature, personal, cal][tab](r);
      if (tab === 1) el.dataset.operation = r.operation;
      fragment.append(el);
    }
    if (!list.length)
      fragment.append(node("p", "No matches. Try another search or clear the filters.", "empty"));
    out.replaceChildren(fragment);
    $("#count").textContent = list.length + " of " + rows.length + (tab ? " operations" : " areas");
    $("#toggle").hidden = tab === 2 || !list.length;
    $("#clear").disabled = !(search.value || mode);
    if (list.length && !tab && !search.value) out.firstElementChild.open = true;
    updateToggle();
  }
  function switchTo(i) {
    tab = i;
    [...$("nav").children].forEach((b, j) => b.setAttribute("aria-pressed", String(j === tab)));
    search.value = "";
    select.replaceChildren(...modes[tab].map((k) => new Option(k)));
    $("#intro").textContent = messages[i];
    $("#legend").hidden = i !== 1;
    $("#coverage").hidden = i !== 2;
    render();
  }
  ["Product", "Personal API", "Cal.com inventory"].forEach((label, i) => {
    const btn = node("button", label);
    btn.append(node("span", String(sections[i].length)));
    btn.onclick = () => switchTo(i);
    $("nav").append(btn);
  });
  const tested = reference.filter((r) => r.local_counterpart === "partial-tested").length;
  $("#coverage").textContent =
    tested + " tested counterparts · " + (reference.length - tested) + " gaps";
  search.oninput = render;
  select.onchange = render;
  $("#clear").onclick = () => {
    switchTo(tab);
    search.focus();
  };
  $("#toggle").onclick = () => {
    const open = !!out.querySelector("details:not([open])");
    out.querySelectorAll("details").forEach((d) => (d.open = open));
    updateToggle();
  };
  function updateToggle() {
    $("#toggle").textContent = out.querySelector("details:not([open])")
      ? "Expand all"
      : "Collapse all";
  }
  out.addEventListener("toggle", updateToggle, true);
  switchTo(0);
}
process.stdout.write(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Calendar coverage · Anveio</title>
<style>
*{box-sizing:border-box}
:root{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:#172421;background:#f5f8f6;--green:#104934;--line:#d7e0dc;--muted:#51645d}
body{margin:0}header{background:white;border-bottom:1px solid var(--line)}
header>div,main{max-width:1100px;margin:auto;padding:18px 30px}main{padding-bottom:75px}
header>div,nav,summary,article,.bar,.tools{display:flex;align-items:center;gap:12px}
header>div{font-weight:700;font-size:18px;letter-spacing:-.5px}
header b{display:grid;place-items:center;border-radius:9px;background:var(--green);width:32px;height:32px;color:white}
header small{margin-left:auto;font-size:13px;letter-spacing:0;color:var(--muted);font-weight:500}
h1{margin:15px 0 18px;font-size:clamp(26px,3vw,34px);letter-spacing:-1.2px;line-height:1.2}
h2{font-size:14px;color:var(--green);margin:0 0 4px}p{margin:0}
nav{gap:6px;flex-wrap:wrap}button,select,input{font:inherit;background:#fff;border:1px solid #c1cfc9;min-height:42px;border-radius:9px;padding:7px 13px;color:inherit;min-width:0}
button,select,summary{cursor:pointer}button{font-size:14px;font-weight:560}
button[aria-pressed=true]{background:var(--green);border-color:var(--green);color:#fff}
button span{font-size:12px;display:inline-block;padding-left:10px;font-variant-numeric:tabular-nums}
button:enabled:not([aria-pressed=true]):hover,summary:hover{background:#eef5f1}
button:disabled{cursor:default;color:#62746d}
:focus-visible{outline:3px solid #117253;outline-offset:2px}
#intro,#coverage,#legend{font-size:14px;max-width:91ch;color:var(--muted);margin-top:14px}
#coverage{font-weight:600;color:var(--green)}#legend{margin-top:7px}
.tools{margin-top:22px;align-items:end}
label{display:grid;gap:6px;min-width:0;font-size:13px;font-weight:600}label:first-child{flex:1}
input,select{width:100%;font-size:16px;font-weight:400}
.bar{justify-content:space-between;min-height:54px;font-size:13px;color:var(--muted)}
.bar button,article button{color:var(--green);font-size:13px;background:transparent;min-height:34px;border:none;text-decoration:underline}
article button{padding:3px 0;max-width:100%;overflow-wrap:anywhere}
details,article,.empty{border-radius:12px;background:#fff;border:1px solid var(--line);margin-bottom:9px}
summary,article,.empty{padding:16px 20px}
summary,article{justify-content:space-between;border-radius:12px;gap:15px;overflow-wrap:anywhere}
summary::-webkit-details-marker{display:none}
summary::after{content:"+";flex:none;font-size:21px;line-height:1.1;color:var(--green)}
details[open] summary::after{content:"−"}
summary strong{min-width:0}
.preview{flex:1;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted);font-size:13px;max-width:58%}
details[open] .preview{visibility:hidden}
.body{padding:17px 20px 20px;border-top:1px solid var(--line);font-size:14px;overflow-wrap:anywhere}
.body>div+div{margin-top:14px}
code{display:block;color:var(--muted);font:13px/1.5 ui-monospace,"SFMono-Regular",Menlo,Consolas,"Liberation Mono",monospace;margin-top:3px}
.fields{display:flex;flex-wrap:wrap;gap:5px}.fields code{max-width:100%;padding:4px 7px;margin:0;border-radius:4px;color:#243b35;background:#f0f4f2}
.badge{background:#e1f0e7;color:#145438;border-radius:6px;font-size:12px;font-weight:600;margin-left:auto;padding:5px 9px;flex:none}
.gap{background:#fff0dc;color:#814515}
footer{color:var(--muted);padding-top:15px;font-size:13px;overflow-wrap:anywhere}
@media(max-width:670px){
header>div,main{padding:14px}nav{gap:5px}nav button{font-size:13px;padding:7px 10px}header small{font-size:11px}
header>div{font-size:16px;gap:8px}
.tools{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px}label:first-child{grid-column:1/-1}
summary,article,.body{padding:14px}summary,.bar{gap:10px}summary{position:relative;flex-wrap:wrap;padding-right:44px}
summary::after{position:absolute;right:15px;top:16px}
.preview{display:none}.badge{margin:0}
article{flex-direction:column;align-items:flex-start;gap:9px}
code{font-size:12px}
}
@media print{.tools,nav,.bar{display:none}details,article{break-inside:avoid}body{background:white}}
</style></head><body>
<header><div><b aria-hidden="true">A</b> Anveio Calendar <small>Offline report</small></div></header>
<main><h1>Implementation and gaps</h1>
<nav aria-label="Compare coverage"></nav>
<p id="intro"></p>
<p id="legend" hidden>An exclamation mark means required. A tilde separates the Cal.com declaration from the Anveio one. This comparison checks top-level fields only. Quote an operation ID for an exact match.</p>
<p id="coverage" hidden></p>
<div class="tools">
<label>Search<input id="search" type="search" autocomplete="off" placeholder="Find a feature, endpoint or field"></label>
<label>Show<select id="scope"></select></label>
<button id="clear">Clear</button></div>
<div class="bar"><span id="count" role="status"></span><button id="toggle">Expand all</button></div>
<section aria-label="Results" id="results"></section>
<footer>Local Guardian snapshot · docs/calendar · No live data or requests</footer>
</main>
<script>(${browse.toString()})(${data})</script>
</body></html>\n`);
