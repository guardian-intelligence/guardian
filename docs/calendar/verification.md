# Anveio Calendar verification · December 28, 2026

**Ready for a local trial with synthetic data.** The first screen is a one-off invitation for one organizer. The organizer offers one to three times and copies a link. A guest confirms one option. The organizer sees the outcome and the guest gets a separate private receipt. The original link stops accepting bookings. Both sides of the preview run on the same computer.

[Try an invitation](README.md#try-it-with-synthetic-data) · [Product ledger](README.md#product-ledger) · [Offline report](README.md#searchable-offline-report) · [API guide](api.md) · [Reference evidence](research.md)

## What was compared

I inspected the signed-in Cal.com interface in Firefox and opened the public booking pages in a second browser. I saw link setup, availability, the email time picker, the guest form and the attendee proposal setting. I stopped before creating a real link or submitting a booking. The [research notes](research.md#two-directions-for-proposing-times) distinguish these observations from the [host proposal description](https://cal.com/changelog) and [public source](research.md#public-source-inspection). I could not verify the exact hosted one-off composer, delivery, post-confirmation flows or gated features firsthand. The three-option cap, hold behavior, guest alternatives and receipt recovery are Anveio decisions.

| Scope | Recorded results | Interpretation |
| --- | --- | --- |
| [Product](README.md#product-ledger) | 76 areas, including earlier team and event work | Each row lists working behavior, verification and remaining limits. The default workspace is personal. |
| [Personal API](anveio-v2.json) | 110 operations on 75 paths, 98 schemas | The built service passed the contract on an isolated loopback server. The document passed a separate offline [OpenAPI schema check](api.md#machine-readable-contract). |
| [Field comparison](cal-personal.tsv) | 49 method and path matches, 61 Anveio-specific paths | Of the 49 matches, 43 have different top-level inputs and 47 have different success data. See [how to read the comparison](api.md#reading-the-personal-comparison). |
| [Cal.com inventory](cal-v2.tsv) | 247 partially tested counterparts and 244 gaps across 491 operations | A passing local method and path pattern is limited evidence. The [Cal.com schema](https://cal.com/docs/api-reference/v2/openapi.json) includes organizations and deprecated APIs. Full API compatibility remains unverified. |

## Local test results

The tested app revision was `11ea8fe8ecfa9198d9fa9985fdd0a3701a1f6834`. The [web image target](../../src/anveio/web/BUILD.bazel) was rebuilt on Latitude. All public browser assets were byte-identical to `3631ba03`, the build used in the offline walkthrough and first-choice timing comparison. The server changed to keep cached reads current after a database restore.

| Check | Result |
| --- | --- |
| `vp run ready` | 27 of 27 tasks succeeded. The nested test run skipped the optional PostgreSQL case. |
| `vp test run` with local PostgreSQL and seven independent fixture sets | 756 of 756 tests passed in 49 files, including 380 calendar tests. |
| Bazel on Linux | `//:workspace_lint` and `//src/anveio/web:image` passed on the web workspace and its build dependencies. The image was built locally and its layers checked. |
| Browser tests on the extracted archive | Full booking journey and 87 registered flows passed in each of Chromium 161, WebKit 27.2 and Firefox 162. Each of the 87 flows also passed by itself in Chromium with a fresh database. The API contract used another fresh database. |
| Competing guests | Each browser selected a different time on the same invitation. Simultaneous confirmation produced one booking, one receipt and two closed forms. |
| Storage and failures | [Two app processes](README.md#two-app-processes-and-a-postgresql-restart) shared a PostgreSQL database. Both refused reads during an outage. Restarting PostgreSQL and then both processes preserved the receipt. Retries left one booking. The SQLite preview also preserved it across a restart. |
| [Backup recovery](README.md#restoring-a-synthetic-backup) | A fresh SQLite package and a newly initialized PostgreSQL cluster each restored a snapshot taken after confirmation. The private receipt worked, the original link stayed closed and exactly one booking remained. A separate test reproduced a stale read when a new database reused a transaction number. The stored revision counter fixed it. |
| Browser tools | The native Chromium WebMCP check passed with its test feature enabled. Other engines used the test registration adapter. Confirmation remained explicit. |
| Interrupted runs | The package recovered a confirmed booking after force-quitting the launcher. During startup and after launch, interruption tests released the development server's port and temporary build. Stopping the browser runner also released the test server, its port and its synthetic database. These process checks ran on Linux. |
| Files | Independent MIME parsing checked two unsent drafts, an attachment and a multilingual calendar export. ZBar decoded 18 images across the three browsers. Each on-screen QR code matched its corresponding download for a one-off, reusable link or profile. The links included no guest details. No physical camera or mail client was tested. |
| Report | The offline report passed search, filtering, disclosure, field comparison and width checks at 320, 375, 768 and 1440 pixels in all three browsers. Network requests were blocked. |

The final checks used the Latitude F4 worker with Node 26.15.1, Vite+ 1.11.1 and PostgreSQL 18.7. The final Linux Bazel run was limited to web targets. An earlier unmodified macOS repository-wide Bazel run stopped at TigerBeetle’s misaligned ARM64 archive in payments. A temporary local repack of that dependency allowed 393 targets to build and all 73 Bazel tests to pass on the earlier revision. No repacked dependency is part of the change.

| Artifact | SHA-256 |
| --- | --- |
| Application archive | `acc0d2bb86cef30053946474983d64ccbe1d232f8f630b1257811306bae63e70` |
| Linux amd64 OCI manifest | `c473143c51c7089dcdb485c887b8e1f3cd24f78112a2e2d831bd3c4dd9856780` |

### Scheduling and time zones

The [verification commands](README.md#verification) describe the independent Python calculations and the TypeScript comparisons. The wall-clock run compared 2,151,360 minutes across 32 zones and 1,494 zone-date pairs, including 18,780 skipped and 17,400 repeated minutes. The final comparison had zero mismatches.

The other checks included 624 scheduling scenarios, 2,512 synthetic calendar imports, 1,690 booking-limit cases, 2,122 recurring series, 1,500 travel scenarios and 1,024 booking-window zone pairs. For the priority flow, a separate model exercised 256 pairs of competing invitations across 8,192 transitions, including stale edits, interrupted holds, approval, rescheduling and cancellation.

### First available choice

These are median milliseconds to the first animation frame after a selectable time appeared in seven fresh Chromium contexts per condition. Both columns used the [same benchmark](README.md#route-loading) on local Bazel archives. The second condition adds 85 ms before every intercepted request. Other tests shared the worker.

| Screen | Before route preloading (`53ba5efb`) | With preloading (`3631ba03`) |
| --- | ---: | ---: |
| Guest, loopback | 365 | 93 |
| Organizer, loopback | 400 | 105 |
| Guest, added delay | 622 | 411 |
| Organizer, added delay | 817 | 509 |

The calendar stopped preloading two unused fonts. The new app requested one extra JavaScript file per screen. Locally gzipped scripts totaled 168,000 bytes on the guest screen and 167,192 bytes on the organizer screen. These are synthetic browser measurements. Production traffic, real network throughput and physical devices were not measured.

### Accessibility

[Automated checks](README.md#automated-accessibility-checks) with axe-core 4.14.1 found zero WCAG rule violations or best-practice violations across 259 captured views per browser. Six embedded calendars were also checked directly in each browser. The six main one-off screens (organizer, created link, desktop invite, phone invite, guest details and receipt) had no incomplete checks in any of the three browsers. This does not establish accessibility conformance.

The reports retain 552 incomplete checks in Chromium, 551 in WebKit and 555 in Firefox. Most involved contrast on striped, partially obscured or overlapping content. Two Firefox checks concerned a closed popup with a zero-size frame. The same popup passed when opened. Its month button measured 32 × 26 CSS pixels and the organizer link occupied its own block. Screen reader testing, physical devices and the remaining manual reviews are open.

## What remains before live use

- No deployment, authorization change, new credential, mail delivery or real provider write was performed. The [current deployment](../../src/infrastructure/deployments/anveio/prod/deck.yaml) lacks the owner and database settings. With no configuration the packaged API returned 503 while health checks still passed.
- A production release needs an approved existing identity and store, tested production backup and recovery procedures, abuse controls and verification of the canonical HTTPS origin through the actual gateway. The tests used synthetic HTTPS requests in-process. Plain HTTP with forwarded headers did not establish a secure owner session.
- Calendar file imports are snapshots. Optional Google adapters were exercised with simulated provider responses only. Automated external synchronization, invitations, reminders, conference creation, payments and webhook delivery are outside the verified flow.
- The [image workflow](../../.github/workflows/images.yml) publishes from `main`. A push can start a rollout. Local build results provide no evidence of production convergence.
