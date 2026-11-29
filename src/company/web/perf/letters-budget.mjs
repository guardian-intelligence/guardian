// Letters budget: what the letter page costs a reader, against the same
// words served as bare HTML (a title, paragraphs, nothing else).
//
//   node perf/letters-budget.mjs [origin] [slug] [--gate]
//
// Run against a production build (`vp build && vp start`); the dev server
// serves unminified CSS. Reports, for both pages:
//   • network — requests and bytes on the wire as the edge would send them
//     (brotli for text; the font is already compressed), first visit and
//     repeat visit (font cached);
//   • CPU — main-thread task time to a settled page under 4x CPU throttle
//     (a mid-range phone), median of RUNS loads.
// --gate exits non-zero when a ratio passes BUDGET.
import { createServer } from "node:http";
import { brotliCompressSync, constants } from "node:zlib";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const gate = process.argv.includes("--gate");
const origin = args[0] ?? "http://127.0.0.1:4252";
const slug = args[1] ?? "the-coding-agent-is-the-next-smartphone";
const BUDGET = 2;
const RUNS = 9;

const brotli = (buffer) =>
  brotliCompressSync(buffer, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }).length;
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const pageUrl = `${origin}/letters/${slug}`;
const pageHtml = await (await fetch(pageUrl)).text();

// The baseline is derived from the served page, so it is always the same
// words: keep the title and the text, drop everything that is treatment.
const title = /<title>(.*?)<\/title>/s.exec(pageHtml)?.[1] ?? "";
const main = /<main[^>]*>(.*)<\/main>/s.exec(pageHtml)?.[1] ?? "";
const bare = main
  .replace(/<\/?(span|div|header|footer|article)[^>]*>/g, "")
  .replace(/ class="[^"]*"/g, "");
const baselineHtml =
  `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>` +
  `</head><body>${bare}</body></html>`;

const server = createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(baselineHtml);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baselineUrl = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);

async function load(url) {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const requests = new Map();
  cdp.on("Network.requestWillBeSent", (event) => {
    // data: URLs are part of the document, and every browser asks any page
    // for a favicon; neither is the page's own network cost.
    if (event.request.url.startsWith("data:") || event.request.url.endsWith("/favicon.ico")) return;
    requests.set(event.requestId, { url: event.request.url, method: event.request.method });
  });
  await page.goto(url, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  const { metrics } = await cdp.send("Performance.getMetrics");
  const metric = (name) => (metrics.find((entry) => entry.name === name)?.value ?? 0) * 1000;
  const fcp = await page.evaluate(
    () => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0,
  );
  const result = {
    task: metric("TaskDuration"),
    script: metric("ScriptDuration"),
    layout: metric("LayoutDuration"),
    style: metric("RecalcStyleDuration"),
    fcp,
    requests: [...requests.values()],
  };
  await context.close();
  return result;
}

async function measure(url) {
  const runs = [];
  for (let run = 0; run < RUNS; run++) runs.push(await load(url));
  const pick = (key) => median(runs.map((run) => run[key]));
  return {
    task: pick("task"),
    script: pick("script"),
    layout: pick("layout"),
    style: pick("style"),
    fcp: pick("fcp"),
    requests: runs[0].requests,
  };
}

const baseline = await measure(baselineUrl);
const sheet = await measure(pageUrl);
await browser.close();
server.close();

// Wire bytes, computed rather than read off localhost (which compresses
// nothing): every GET the page made, text brotli'd, the font as shipped.
async function wireBytes(requests) {
  let first = 0;
  let repeat = 0;
  const rows = [];
  for (const request of requests) {
    if (request.method !== "GET") {
      rows.push(
        `    ${request.method} ${new URL(request.url).pathname} (page-view beacon, after load)`,
      );
      continue;
    }
    const body = Buffer.from(await (await fetch(request.url)).arrayBuffer());
    const font = request.url.endsWith(".woff2");
    const bytes = font ? body.length : brotli(body);
    first += bytes;
    if (!font) repeat += bytes;
    rows.push(
      `    GET ${new URL(request.url).pathname} ${bytes} B${font ? " (cached after first visit)" : ""}`,
    );
  }
  return { first, repeat, rows };
}

const baselineWire = {
  first: brotli(Buffer.from(baselineHtml)),
  repeat: brotli(Buffer.from(baselineHtml)),
};
const sheetWire = await wireBytes(sheet.requests);

const ratio = (a, b) => (a / b).toFixed(2);
const ms = (value) => `${value.toFixed(1)} ms`;
console.log(`letter: ${pageUrl}`);
console.log(`\nnetwork (bytes on the wire)`);
console.log(`  bare HTML     ${baselineWire.first} B, 1 request`);
console.log(`  letter page   ${sheetWire.first} B first visit, ${sheetWire.repeat} B repeat visit`);
console.log(sheetWire.rows.join("\n"));
console.log(
  `  ratio         ${ratio(sheetWire.first, baselineWire.first)}x first visit, ${ratio(sheetWire.repeat, baselineWire.repeat)}x repeat visit`,
);
console.log(`\nCPU (main thread, 4x throttle, median of ${RUNS})`);
for (const [name, result] of [
  ["bare HTML", baseline],
  ["letter page", sheet],
]) {
  console.log(
    `  ${name.padEnd(12)}  tasks ${ms(result.task)}  (script ${ms(result.script)}, style ${ms(result.style)}, layout ${ms(result.layout)})  FCP ${ms(result.fcp)}`,
  );
}
const cpuRatio = sheet.task / baseline.task;
console.log(`  ratio         ${cpuRatio.toFixed(2)}x`);

if (gate) {
  const failures = [];
  if (cpuRatio > BUDGET) failures.push(`CPU ${cpuRatio.toFixed(2)}x`);
  if (sheetWire.repeat / baselineWire.repeat > BUDGET) failures.push("repeat-visit bytes");
  if (failures.length > 0) {
    console.error(`FAIL: over the ${BUDGET}x budget: ${failures.join(", ")}`);
    process.exit(1);
  }
}
