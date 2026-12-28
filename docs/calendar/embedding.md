# Share a booking link

Use **Links → Options → Embed**. The four choices come from the signed-in [reference walkthrough](research.md). This SDK and its event names are Anveio-specific. No Cal.com code or account is needed.

## QR codes

Use the **QR code** button beside a ready invitation, **Links → Options → QR code** on a personal link, or **Settings → Profile QR code**. The preview shows the exact guest URL. **Download PNG** saves an image for printing with a white border. The browser renders it locally, with no external QR service. It excludes the page’s query, fragment and organizer controls. A one-off code grants anyone who has it the same opportunity to book as the original URL. Changing a public profile name in the URL or changing the link slug requires a fresh code. Loopback links only work on the computer running the preview.

Run `CALENDAR_CASE=qr node src/anveio/web/scripts/calendar-e2e.mjs` after a build. The test decodes pixels from both the screen and the exported PNG, opens all three destinations, and books a single-use link in a separate mobile context. It checks that a successful booking dismisses the code when the organizer returns.

## Email

Choose a date and tap times to add or remove suggestions. **Copy for email** tries to place rich HTML and text on the clipboard and falls back to text. **Copy plain text** and **Copy HTML** give explicit alternatives. **Download draft (.eml)** saves the same suggestions in a file with a subject, plain text and HTML. No sender, recipient or calendar request is included. Some mail readers may preview the file instead of opening an editor. Keep private links and files private. Nothing is sent.

- A suggestion links to the reusable schedule. A person can pick another open time. The all-times link shows that schedule.
- For a single meeting with a choice of up to three starts, use **Create single-use invite** before copying. This creates a new private URL limited to those exact starts and duration. Its alternatives close on the first booking or pending request. It leaves the original reusable schedule intact. Earlier copies of the reusable link stay unrestricted.
- The stand-alone **One-off invite** composer is faster if the options fall outside normal weekly hours. It includes an email preview for its exact options.
- Opening a specific time checks current availability and attempts a short hold when the document is visible. If this tab already has a different time held for the same link, compare the two and choose **Keep held time** or **Switch time**. Keeping does not extend the timer. A failed switch leaves the existing hold intact until it expires. **Release and see times** clears the hold and lets you pick again. Confirmation still requires the guest form. Copying suggestions and creating an alias on a reusable link do not reserve availability. Stand-alone one-off invites hold their options by default until selection, expiry, release or pause. The scheduling zone in these URLs is the sender's display choice. The recipient can change it on unlocked links.

## Websites

Copy **Website code** into a page you control. Use the URL from your actual link. This example illustrates the intended canonical paths. Only loopback URLs work in the local preview and both pages must be served over HTTP or HTTPS.

```html
<div data-anveio-calendar="https://anveio.com/calendar/p/example/review"
     data-display="inline" data-label="Book a review"
     data-theme="system" data-layout="month" data-accent="#0c604e"></div>
<script defer src="https://anveio.com/calendar/embed.js"></script>
```

Include the script once per document. For a floating button set `data-display="floating"` and optionally `data-side="left"`. To open from an element you style, use the same attributes on a `<button type="button">` with `data-display="click"`. Pop-ups load when opened. Themes are `system`, `dark` and `light`. Layouts are `month`, `week` and `column` subject to the organizer's allowed list. The accent is a six-digit hex color. Give the frame an accessible label.

The script accepts public meeting paths on its own origin. An embed is visible to page visitors. Never supply an organizer URL, a receipt, a confidential link or personal data in a public page's HTML. If using a content security policy, allow the Anveio script and frame origin. The generated widget applies inline styles. For stricter sites use a link or an iframe with `?embed=1` and your own sizing.

## JavaScript

After the script loads, scan inserted markup with `window.AnveioCalendar.scan()`, or use a plain container without attributes and initialize it explicitly.

```js
const element = document.querySelector("#pick-time");
element.addEventListener("anveio:confirmed", () => showThanks());
const widget = window.AnveioCalendar.mount(element, {
  url: "https://anveio.com/calendar/p/example/review",
  display: "inline",
  prefill: { name: "Example guest", email: "guest@example.test" }
});
// On removal, call widget.destroy().
```

The returned object also has `open()` and `close()` for dialogs. Repeated scans preserve the instance. To replace configuration, destroy and mount again. Prefill travels directly to the frame after it signals readiness. It fills empty controls, never submits, and does not enter the URL.

Bubbling DOM events have the prefix `anveio:`. Listen for `ready`, `opened`, `closed`, `selected`, `requested`, `confirmed`, `rescheduled`, `cancelled` and `error` (invalid declarative setup). A page change can fire `ready` again. The receiver checks the frame window and origin. The scheduling frame communicates only action names and height. Treat these as display hints. Confirm booking state with an authorized server call if needed.

For local tests, run the [built browser journey](README.md#verification) with `CALENDAR_CASE=website` or `CALENDAR_CASE=picked`. The website test uses a second loopback HTTP server and denies external requests. Live third-party cookie/storage restrictions, cross-site provider logins, strict site policies and delivery to actual mail clients remain unverified.

The browser SDK publishes a single non-executing `script#anveio-calendar-instructions[type="text/markdown"]` in the host document head. It lists distinct mounted booking documents, strips URL parameters and fragments and never reads the form. Destroying the final instance removes its link. Embedding an invitation on a public page makes its URL visible to everyone who visits.
