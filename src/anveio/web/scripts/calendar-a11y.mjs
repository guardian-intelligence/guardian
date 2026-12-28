// Opt-in automated browser checks. The library is injected by Playwright
// on isolated local test pages only. It is never a client dependency.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import axe from "axe-core";
import { strict as assert } from "node:assert";
export function auditCalendar(output, engine, group) {
  const file = join(output, "accessibility-" + engine + (group ? "-" + group : "") + ".json");
  const report = { tool: "axe-core", version: axe.version, engine, pages: [] };
  const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
  return {
    async inspect(page, name) {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe.source);
      const results = await page.evaluate(async (runOnly) => {
        const { violations, incomplete } = await window.axe.run(document, {
          runOnly,
          resultTypes: ["violations", "incomplete"],
        });
        return {
          violations: violations.map(({ id, impact, nodes, tags }) => ({
            id,
            impact,
            advisory: tags.includes("best-practice"),
            nodes: nodes.map(({ target, failureSummary }) => ({ target, reason: failureSummary })),
          })),
          review: incomplete.map(({ id, nodes }) => ({
            id,
            count: nodes.length,
            nodes: nodes.map(({ target, failureSummary }) => ({ target, reason: failureSummary })),
          })),
        };
      }, tags);
      report.pages.push({ name, ...results });
      writeFileSync(file, JSON.stringify(report, null, 2));
      if (results.violations.length)
        console.log(
          "Check",
          name,
          results.violations.map((x) => x.id + "(" + x.nodes.length + ")").join(" "),
        );
    },
    finish() {
      const all = report.pages.flatMap((p) => p.violations);
      const blocking = all.filter((v) => !v.advisory);
      console.log(
        "Automated accessibility checks",
        report.pages.length,
        "views,",
        all.length - blocking.length,
        "best-practice findings,",
        blocking.length,
        "WCAG rule findings.",
      );
      assert.equal(blocking.length, 0, "See " + file);
    },
  };
}
