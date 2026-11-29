// Photograph letters' share cards into public/og-png/letter/<slug>.png — the
// 1200×630 raster X and LinkedIn require (neither renders SVG cards).
//
//   node scripts/render-letter-og.mjs [origin] [slug ...]
//
// The card is the page /letters/<slug>/card: the same sheet and type as the
// letter. With no slugs, every letter linked from <origin>/letters is
// rendered. Run against a local server (scripts/preview.sh) so new letters
// can be carded before they are public; commit the PNGs.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [origin = "http://127.0.0.1:4252", ...named] = process.argv.slice(2);
const outDir = new URL("../public/og-png/letter/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const slugs =
  named.length > 0
    ? named
    : [
        ...(await (await fetch(`${origin}/letters`)).text()).matchAll(
          /href="\/letters\/([^"/]+)"/g,
        ),
      ].map((match) => match[1]);

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const slug of new Set(slugs)) {
  const response = await page.goto(`${origin}/letters/${slug}/card`);
  if (!response?.ok()) throw new Error(`${slug}: card responded ${response?.status()}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${outDir}${slug}.png` });
  console.log(`${outDir}${slug}.png`);
}
await browser.close();
