# Running the Anveio calendar

[Open Calendar](https://anveio.com/calendar) · [Offer times](README.md#offer-times) · [HTTP guide](api.md) · [Verification](verification.md)

This deployment serves one company organizer. The organizer chooses one to three starts, checks the invitation preview and creates one private URL. A guest opens that URL, picks a time and confirms. The guest can use the private confirmation page to download a calendar file and manage the booking. A confirmed one-off closes to other guests, including anyone holding an earlier copy of the page.

## Where to sign in

Choose **Sign in with Google** and select the authorized account. A fallback **Organizer access token** is available on [anveio.com/calendar](https://anveio.com/calendar). The secret is held separately from this repository. It belongs only to Calendar. Enter it only at the canonical HTTPS site and never in a guest form or URL. The organizer can sign out from the sidebar. Sessions last up to eight hours, with a 30-minute inactivity timeout.

The starting profile uses the company name, Pacific time and a 30-minute duration. Check the display name and time zone before sharing. The organizer can change their details in Settings or adjust an invitation. Keep the guest link private. The link grants the ability to claim a time. Keep receipt links private too.

The organizer must share links and communicate changes. The service has no mail transport or automatic conference creation. **Calendars → Import .ics** reads a snapshot of busy times. Refresh the import when that outside calendar changes. Anveio reservations protect times in this workspace only.

## Personal Google account

One Web application client in the personal Google Cloud project uses the exact redirect URI `https://anveio.com/calendar/api/v2/google/callback`. Enable Calendar API. Use the [web server flow](https://developers.google.com/identity/protocols/oauth2/web-server) with external audience, production publishing status and personal use. Google may show an unverified app warning. See the [privacy page](https://anveio.com/calendar/privacy).

Interactive sign-in requests only `openid email`. A browser-bound, single-use PKCE transaction expires in ten minutes and also expires on restart. The Google userinfo subject and verified address must match the offline grant. Browser sign-out leaves server scheduling active.

The separate offline grant adds [calendar.freebusy and calendar.events.owned](https://developers.google.com/workspace/calendar/api/auth). The latter permits writes across owned calendars. The code addresses only primary. OpenBao stores a single JSON string property `grant` with client, secret, subject, email and refresh fields. External Secrets mounts it read-only at `ANVEIO_PERSONAL_GOOGLE_FILE`. Keep values and callback query strings private. After revocation obtain fresh offline consent for the same organizer, update the protected value, wait for External Secrets and roll the single writer through GitOps. Never put the grant in a build environment.

Free/busy reads use short-lived caching for browsing. Booking writes require fresh checks and fail closed if Google is unreachable. The remote calendar can change between check and acceptance. An overlapping move may conflict with the old Google copy. The server checks accepted bookings every 20 seconds, including future bookings after restart. The adjacent .google journal records pending work and acknowledged versions. Preserve it with the database. A deterministic ID and private marker allow safe recovery after a lost create reply. Conditional changes refuse attendee lists, recurrence and unrelated events. Avoid editing copies in Google. Changes there do not flow back into bookings. The copy contains title, location and times. Unaccepted options stay in Anveio. No attendee list or guest receipt goes to Google.

## Which path does what

| Path | Purpose |
| --- | --- |
| [Calendar](https://anveio.com/calendar) | Sign in, then compose a single-use invitation |
| [Bookings](https://anveio.com/calendar/bookings) | Review the result and manage requests |
| [Calendars](https://anveio.com/calendar/apps) | Manage local calendars, import busy times and download the API specification |
| `/calendar/i/{id}` | Private offer for the guest |
| `/calendar/booking#…` | Guest receipt with its secret in the URL fragment |
| [OpenAPI](https://anveio.com/calendar/api/v2/openapi.json) | Machine-readable description of the 110 personal operations. The document is public and carries no customer records. |
| [Readiness](https://anveio.com/calendar/api/v2/health) | Store check for the dedicated service. The success body reports only readiness. |

## Production boundary

The [Calendar manifest](../../src/infrastructure/deployments/anveio/prod/calendar.yaml) uses the same digest as [Anveio web](../../src/infrastructure/deployments/anveio/prod/deck.yaml). The dedicated ingress handles `/calendar` and its descendants. The rest of the site continues to serve assets at `/deck/assets`. The legacy `/cal` contact-card redirect is separate.

- Cloudflare origin-pull authentication and the host-network ingress sit in front of Calendar. The service checks the canonical host and forwarded HTTPS scheme. Only the dedicated tenant mode permits this termination arrangement. Its network policy allows cluster DNS and public TCP 443. The server limits provider requests to fixed Google endpoints and rejects redirects. The network policy itself does not restrict hostnames.
- The verifier in the generated ConfigMap is a SHA-256 digest of a randomly generated 256-bit token. It is safe to publish only for high-entropy random input. Never use a human password or a password digest. A verifier change rolls the pod and invalidates prior browser sessions. Token rotation requires separate authorization.
- The [session handler](../../src/anveio/web/src/calendar/ownerSession.server.ts) restricts the host-only browser cookie to the API path. Guest requests omit the organizer marker. The local preview header cannot grant access. Missing or mixed storage or authentication settings fail closed.
- Calendar pages use private, non-cacheable responses, no referrer, and a separate script nonce on each render. The edge receives [no-transform](https://developers.cloudflare.com/web-analytics/get-started/) so analytics code stays off private paths. [Frame restrictions](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors) prevent embedding the organizer. Guest booking embeds remain supported. Origin ingress access logs are disabled for the Calendar path. Treat edge logs, database contents, exports, screenshots, receipts and backups as sensitive.

## Storage and availability

One writer uses SQLite in a private subdirectory on a retained, encrypted 1 GiB volume. The [storage class](../../src/infrastructure/base/storage/storageclasses.yaml) uses a single placement. Keep one replica and the [Recreate deployment strategy](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#recreate-deployment). Image changes cause a brief interruption while the writer is replaced. A rollout can pause new sign-ins and bookings. After a lost response, use the original invitation or receipt and the built-in recovery flow before attempting another booking.

The live deployment is not highly available. [Volume retention](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#retain) does not provide a backup. The isolated [restore checks](README.md#restoring-a-synthetic-backup) exercise the [online backup API](https://www.sqlite.org/backup.html). Copying just a running database file can omit committed changes in the [write-ahead log](https://www.sqlite.org/wal.html). There is no verified off-cluster backup or point-in-time recovery for this installation.

## Verify a release

1. Match the published image digest to both pins in Git, then check the applied revision of `guardian-anveio-prod`, the bound claim, available replica and restart count. The [image workflow](../../.github/workflows/images.yml) publishes web changes. Flux reconciles the manifests. This service uses no Flagger canary.
2. Check the public readiness response, calendar page, owner session status and rejection of anonymous access to the workspace. The [edge probe](../../src/infrastructure/deployments/alerting/synthetic-probes.yaml) samples the readiness path every 15 seconds. Observe `probe_success{guardian_surface="anveio-calendar"}` and response codes through a complete post-rollout alert window. Keep invitation and receipt values out of labels.
3. Exercise acceptance on an isolated build with `node src/anveio/web/scripts/calendar-tenant.mjs` and the [test commands](README.md#verification). Production checks can read schedules and preview times without creating a link, reservation or booking. Sign out after the check and verify revocation. Never put real credentials in the worker, repository, shell arguments or test logs.
