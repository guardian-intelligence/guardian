# Running the Anveio calendar

[Open Calendar](https://anveio.com/calendar) · [Offer times](README.md#offer-times) · [HTTP guide](api.md) · [Verification](verification.md)

This deployment serves one company organizer. The organizer chooses one to three starts, checks the invitation preview and creates one private URL. A guest opens that URL, picks a time and confirms. The guest can use the private confirmation page to download a calendar file and manage the booking. A confirmed one-off closes to other guests, including anyone holding an earlier copy of the page.

## Where to sign in

Use the **Organizer access token** field on [anveio.com/calendar](https://anveio.com/calendar). The secret is held separately from this repository. It belongs only to Calendar. Enter it only at the canonical HTTPS site and never in a guest form or URL. The organizer can sign out from the sidebar. Sessions last up to eight hours, with a 30-minute inactivity timeout.

The starting profile uses the company name, Pacific time and a 30-minute duration. Check the display name and time zone before sharing. The organizer can change their details in Settings or adjust an invitation. Keep the guest link private. The link grants the ability to claim a time. Keep receipt links private too.

The organizer must share links and communicate changes. The service has no mail transport, external calendar grant or automatic conference creation. **Calendars → Import .ics** reads a snapshot of busy times. Refresh the import when that outside calendar changes. Anveio reservations protect times in this workspace only.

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

- Cloudflare origin-pull authentication and the host-network ingress sit in front of Calendar. The service checks the canonical host and forwarded HTTPS scheme. Only the dedicated tenant mode permits this termination arrangement. Its network policy denies outbound connections.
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
