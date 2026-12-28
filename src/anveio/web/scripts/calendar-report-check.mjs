import { chromium, webkit, firefox, expect } from "@playwright/test";
import axe from "axe-core";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
// Pin the snapshot totals so inventory or ledger changes get a deliberate review.
const report = execFileSync(process.execPath, [
  fileURLToPath(new URL("./calendar-report.mjs", import.meta.url)),
]);
const home = mkdtempSync(join(tmpdir(), "anveio-coverage-"));
try {
  const path = join(home, "Anveio-Coverage.html");
  writeFileSync(path, report, { mode: 0o600 });
  const file = pathToFileURL(path).href;
  const problems = [];
  for (const engine of [chromium, webkit, firefox]) {
    const browser = await engine.launch();
    try {
      for (const width of [1440, 768, 375, 320]) {
        const page = await browser.newPage({
          viewport: { width, height: width > 700 ? 941 : 840 },
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.route(/^https?:/, (r) => {
          errors.push("offsite");
          return r.abort();
        });
        await page.goto(file);
        assert.deepEqual(errors, []);
        const button = (s) => page.getByRole("button", { name: s });
        const search = page.locator("#search"),
          scope = page.locator("#scope");
        async function check(key) {
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            engine.name() + " " + width + " " + key,
          );
          if ([320, 1440].includes(width)) {
            if (!(await page.evaluate(() => !!window.axe)))
              await page.addScriptTag({ content: axe.source });
            const findings = await page.evaluate(async () => {
              const r = await window.axe.run(document, {
                runOnly: {
                  type: "tag",
                  values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
                },
              });
              return r.violations.map((v) => [v.id, v.nodes[0]?.target]);
            });
            if (findings.length) problems.push([engine.name(), width, key, findings]);
          }
        }
        await expect(page.locator("details")).toHaveCount(76);
        await expect(page.locator("details[open] summary")).toContainText("One-off invitations");
        await check("intro");
        await scope.selectOption({ label: "One-off workflow" });
        await expect(page.locator("details")).toHaveCount(12);
        await search.fill("competing acceptances");
        await expect(page.locator("details")).toHaveCount(1);
        await button("Expand all").click();
        await expect(page.locator("details[open]")).toHaveCount(1);
        await button("Collapse all").click();
        await search.fill("not-in-any-ledger-0000998");
        await expect(page.locator(".empty")).toBeVisible();
        await button("Clear").click();
        await button(/Personal API/).click();
        await expect(page.locator("details")).toHaveCount(110);
        await scope.selectOption({ index: 2 });
        await expect(page.locator("details")).toHaveCount(49);
        await scope.selectOption({ index: 3 });
        await expect(page.locator("details")).toHaveCount(61);
        await scope.selectOption({ index: 1 });
        await expect(page.locator("details")).toHaveCount(7);
        await check("path");
        await button(/Cal.com inventory/).click();
        await expect(page.locator("article")).toHaveCount(491);
        await scope.selectOption({ index: 2 });
        await expect(page.locator("article")).toHaveCount(244);
        await scope.selectOption({ index: 1 });
        await expect(page.locator("article")).toHaveCount(247);
        await search.fill("POST /v2/bookings");
        await check("inventory");
        await page.getByRole("button", { name: "Compare book", exact: true }).click();
        await expect(page.locator('details[data-operation="book"]')).toHaveAttribute("open", "");
        await expect(page.locator('details[data-operation="book"] summary')).toBeFocused();
        await expect(page.locator("details")).toHaveCount(1);
        await expect(button("Collapse all")).toBeVisible();
        await check("book");
        await button("Clear").click();
        await button("Expand all").click();
        await expect(page.locator("details[open]")).toHaveCount(110);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        );
        await button("Collapse all").click();
        await expect(page.locator("details[open]")).toHaveCount(0);
        await page.close();
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, "functional");
      }
    } finally {
      await browser.close();
    }
  }
  console.log("accessibility", problems.length, JSON.stringify(problems.slice(0, 4)));
  assert.equal(problems.length, 0);
} finally {
  rmSync(home, { force: true, recursive: true });
}
