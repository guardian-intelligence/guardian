# Anveio Calendar

The [live organizer](https://anveio.com/calendar) and the [personal API description](https://anveio.com/calendar/api/v2/openapi.json) are served from one [dedicated deployment](../../../docs/calendar/deployment.md).

Run `vp run @guardian/anveio-web#calendar` from the workspace root for a loopback-only preview of `/calendar`. See [Anveio Calendar](../../../docs/calendar/README.md) for local use, tested scope, API coverage and release gaps.

# Anveio deck

In production, `/deck` redirects permanently to the homepage. The Vite dev
server still serves the deck at `/deck` for local previews. Its Open Graph
and X cards use a PNG screenshot of the first slide, including the shared
brand and bundled fonts. The complete 16:9 slide fits a 1200×630 black canvas.

After editing the title, its CSS, fonts or shared brand, regenerate from the
workspace root:

```sh
vp run @guardian/anveio-web#social-preview
```

The helper starts the local source server on port 4264 and uses the catalog-pinned
Playwright Chromium (install its browser with `vp exec playwright install chromium`
from `src/anveio/web` if needed). Commit the PNG and `social-preview.json`.
The image filename is content-addressed so new designs get a fresh image URL;
X may still cache the card for an already-shared page URL. CI rejects stale
source fingerprints or missing/corrupt PNGs. It doesn't require a browser.

The assets under `/deck/` remain available and unlisted
(`noindex, nofollow, noarchive`).
