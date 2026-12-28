# Anveio Calendar verification · December 28, 2026

**[Live for one organizer](https://anveio.com/calendar).** The organizer signs in, picks one to three starts and copies a single-use link. A guest can confirm one option and receive a private receipt. The original offer then closes. See [access, storage and limits](deployment.md).

[Try an invitation](README.md#try-it-with-synthetic-data) · [Product ledger](README.md#product-ledger) · [Offline report](README.md#searchable-offline-report) · [API guide](api.md) · [Reference evidence](research.md)

## What was compared

I inspected the signed-in Cal.com interface in Firefox and opened the public booking pages in a second browser. I saw link setup, availability, the email time picker, the guest form and the attendee proposal setting. I stopped before creating a real link or submitting a booking. The [research notes](research.md#two-directions-for-proposing-times) distinguish these observations from the [host proposal description](https://cal.com/changelog) and [public source](research.md#public-source-inspection). I could not verify the exact hosted one-off composer, delivery, post-confirmation flows or gated features firsthand. The three-option cap, hold behavior, guest alternatives and receipt recovery are Anveio decisions.

| Scope | Recorded results | Interpretation |
| --- | --- | --- |
| [Product](README.md#product-ledger) | 76 areas, including earlier team and event work | Each row lists working behavior, verification and remaining limits. The default workspace is personal. |
| [Personal API](anveio-v2.json) | 110 operations on 75 paths, 98 schemas | The built service passed the contract on an isolated loopback server. The document passed a separate offline [OpenAPI schema check](api.md#machine-readable-contract). |
| [Field comparison](cal-personal.tsv) | 49 method and path matches, 61 Anveio-specific paths | Of the 49 matches, 43 have different top-level inputs and 47 have different success data. See [how to read the comparison](api.md#reading-the-personal-comparison). |
| [Cal.com inventory](cal-v2.tsv) | 247 partially tested counterparts and 244 gaps across 491 operations | A passing local method and path pattern is limited evidence. The [Cal.com schema](https://cal.com/docs/api-reference/v2/openapi.json) includes organizations and deprecated APIs. Full API compatibility remains unverified. |

## Live deployment checks

The [API release](https://github.com/guardian-intelligence/guardian/commit/07e3a85f7bef35ad9a5d2a9e4cfc0862da386259) and [production pins](https://github.com/guardian-intelligence/guardian/commit/f1c49716c57e94139b1c4002ddaef2808f267dda) put the same image on the dedicated writer and the Anveio site. The published digest was `sha256:511d0da88bf91826dfd4e32eaea48641b0c0ade9aae2ed4a19d6fe1976f75709`. The organizer check, anonymous browser checks and contract comparison below ran against this release.

The [app release](https://github.com/guardian-intelligence/guardian/commit/ea0311255bf6c55f568dbd80db6b773d5350fcb1) and [dedicated deployment](https://github.com/guardian-intelligence/guardian/commit/1bc3dc51d57d7a6a63ee7f3f377c4bf05fba0d81) reached production through Git and Flux on December 28. The [browser privacy update](https://github.com/guardian-intelligence/guardian/commit/ffe6d24e3dd3f95d7025a530ae0f157e485a0323) and [matching image pins](https://github.com/guardian-intelligence/guardian/commit/b07eeadff3cb5059df4eca6e38bf4894b88d16ab) followed. Build and test, CodeQL and image publication checks for the app and privacy revisions passed.

| Check | Evidence |
| --- | --- |
| Public edge | Calendar and readiness returned HTTP 200. The workspace rejected anonymous and development-header requests with 401 and a cross-site session request with 403. The existing home, contact card, `/cal` and `/deck` routes retained their expected behavior. |
| Organizer access | The approved credential established a live session over HTTPS. Cookie checks covered host scope, API path, Secure, HttpOnly, Strict and lifetime. The session read the composer, schedule, bookings and three availability decisions. Guest requests with the same cookie and no organizer marker could not read private records. The old cookie returned 401 after sign-out. |
| Persistence | A second temporary session crossed a real image and pod replacement. The bound volume, session metadata and schedule IDs matched afterward. The replacement served the composer. Revocation succeeded. No guest booking, offer, provider write or real invitation was used for this check. |
| API | The [live specification](https://anveio.com/calendar/api/v2/openapi.json) matched the checked-in contract after applying the live server and authentication descriptions. It listed only the production HTTPS endpoint, with no preview credentials or local addresses. No booking operations were invoked to check this document. |
| Browser | Anonymous Chromium, Firefox and WebKit tests on Latitude loaded the public sign-in form at 1440, 390 and 320 CSS pixels. They checked overflow, the masked field and invalid input. No third-party requests, writes, failed assets or page errors occurred. Authenticated browser journeys with guests ran in isolation. |
| Availability | The 15-second edge series recorded a 503 at 21:26:23 UTC during the privacy release and another at 21:42:53 during the API release. A separate client observed one 502 and five 503s between successful checks at 21:42:52 and 21:43:03. These samples bound the interruption without measuring its exact duration. Each rollout replaces the sole writer. |
| Signals | ClickHouse returned zero Calendar events in the initial window. There is no production user latency or satisfaction estimate. The monitoring identity could read Alertmanager and the Alerta notification relay. Direct Alerta API access required additional authorization. |

## Isolated release tests

The release build passed the complete browser journey and 87 registered flows in each of Chromium, Firefox and WebKit. When the three engines tried to confirm different starts on one invitation at the same time, exactly one received a private receipt and the other two saw closed forms. Chromium also passed the native browser tool check with WebMCP enabled.

The [image pin build](https://github.com/guardian-intelligence/guardian/actions/runs/52391245131) exposed a test that treated any occurrence of three phone digits inside an unrelated random ID as a disclosure. The revised assertion checks the exact response fields and ID format. In an isolated replay the same ID passed and a deliberately added phone field failed. All 381 Anveio web tests then passed on Latitude. The embedding check also verifies rejection of the organizer frame before removing that test element. WebKit leaves an empty browser document there. Accessibility checks still inspect all actual guest frames.

On Latitude, the release with the API description passed all 374 Calendar tests, including the optional two-pool PostgreSQL test. A clean built server exercised 110 personal HTTP operations. The production-shaped fixture checked a three-time booking, a guest receipt across restart, rejection of local credentials and a single acceptance. The public specification was identical for anonymous and signed-in requests before and after a synthetic booking. The download and the guest embed with a separate framing origin passed in Chromium, Firefox and WebKit. SQLite snapshot restore and the two-process PostgreSQL restart tests passed separately.

## Earlier development test results

Commit identifiers in this section refer to the development worktree before the release was combined into one commit. The tested app revision was `11ea8fe8ecfa9198d9fa9985fdd0a3701a1f6834`. The [web image target](../../src/anveio/web/BUILD.bazel) was rebuilt on Latitude. All public browser assets were byte-identical to `3631ba03`, the build used in the offline walkthrough and first-choice timing comparison. The server changed to keep cached reads current after a database restore.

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

## Remaining limits

- The live deployment has one writer and brief release interruptions. A retained volume survived replacement. Off-site restore, production capacity testing, load-related abuse controls and disaster recovery remain open.
- Calendar file imports are snapshots. The personal tenant now has Google OAuth and automatic primary-calendar copies. Live checks use reads only. Google writes, retries, moves and cancellations use synthetic provider replies. Secondary-calendar adapters remain separate. No automated invitation mail, reminders or conference provisioning.
- The hosted Cal.com organizer proposal and a real Cal.com acceptance were not exercised. The independent Anveio guest flow uses synthetic data for end-to-end tests. Production checks avoid real invitations and bookings.
- [Product and API gaps](README.md#product-ledger) include differences in authentication, fields, identifiers and supported resources. The personal contract cannot serve as a drop-in client for Cal.com.
