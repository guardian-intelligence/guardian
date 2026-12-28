# Anveio Calendar HTTP guide

The live base URL is `https://anveio.com/calendar/api/v2`. The version denotes an Anveio API with Cal-inspired resources. Its UUID identifiers, extension paths, authentication, supported fields, pagination, responses and errors differ from hosted Cal.com. No Cal.com token or connection is used. See the [operation inventory](cal-v2.tsv) and [validation schemas](../../src/anveio/web/src/calendar/model.ts).

## Mac agent client

Install the [client](../../tools/anveio-calendar/anveio-calendar) with `install -m 700 tools/anveio-calendar/anveio-calendar ~/.local/bin/anveio-calendar`. It uses the existing organizer entry in login Keychain and a fixed HTTPS origin. Run `anveio-calendar describe` for offline JSON instructions or `anveio-calendar status` for live provider checks. Keep results private.

```sh
anveio-calendar check 2030-01-07T10:00-08:00 2030-01-08T14:00-08:00
anveio-calendar invite --title "Design review" 2030-01-07T10:00-08:00 2030-01-08T14:00-08:00
anveio-calendar bookings
```

Replace sample times before use. Only the second example creates a real link and holds choices. Sharing requires separate authorization. Use `book --help` for a direct booking with a known link ID and an authorized guest. Identical writes reuse a private idempotency key for retries within 24 hours. Neither command sends email.

The personal deployment adds operational endpoints outside the 110-operation contract. Browser GET `google/start` redirects to Google. GET `google/callback` completes the session. Organizer GET `google/status` returns connected and syncHealthy for the configured grant and last reconciliation. GET `calendars/google/check` exercises availability. See [server setup](deployment.md#personal-google-account). The optional shared-store adapters below are independent.

## Machine-readable contract

Download the [live OpenAPI document](https://anveio.com/calendar/api/v2/openapi.json) from **Calendars → Calendar API** or request `GET /calendar/api/v2/openapi.json` without credentials. Its only server is Anveio. A preview at that path advertises its own loopback port and omits organizer bearer authentication. The [repository copy](anveio-v2.json) is the generator and contract-test fixture. Use an isolated preview for interactive experiments.

The [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.1.html) description covers 110 operations on 75 paths. It describes default Anveio representations without the optional versioned field adapter. Keep bearer tokens, guest receipts, proposal receipts, idempotency keys and reservation UIDs private. A booking UID alone cannot authorize changes by a guest.

For a simple client, use `checkTimes` before `createInvite`. Share the returned ID as `/calendar/i/{id}`. The guest uses `getOffer`, `reserve` and `book`. After acceptance, the guest uses `getReceipt` and the organizer uses `getInviteStatus`. For an alias pass the listing's `privateLinkId` as the selector. A status of `pending` still needs organizer approval.

The [generator](../../src/anveio/web/scripts/calendar-openapi.mjs) uses [Valibot's JSON Schema conversion](https://valibot.dev/guides/json-schema/) for shared input shapes. Runtime checks include normalization, contact and question rules, valid time zones, dates, current availability, permissions and cross-field limits. Clients should ignore additional response fields. For updates, consult the relevant operation for version headers and which fields are replaceable.

The [contract test](../../src/anveio/web/scripts/calendar-contract.mjs) builds requests from operation IDs. It checks path, query, header and JSON input, the success status and the response envelope with [Ajv 2020-12](https://ajv.js.org/json-schema.html). Each documented organizer operation must also reject the same call without authentication. Selected error cases include malformed inputs, expired or used links, stale versions, replay conflicts and unavailable receipts. It checks that the generated document matches the checked-in one and that every operation has a successful example. The built-server run uses the same requests and a new test database. This verifies exercised examples only.

Run from the repository root. The first two commands regenerate the checked-in contract after intentional changes. If the inputs or responses change, regenerate the [personal comparison](#reading-the-personal-comparison) as well. Review the JSON diff. Routine validation leaves it untouched.

```sh
CALENDAR_API_DOC=write vp test run src/anveio/web/scripts/calendar.test.mjs -t 'OpenAPI contract'
vp fmt docs/calendar/anveio-v2.json --write
CALENDAR_COVERAGE=check vp test run src/anveio/web/scripts/calendar.test.mjs
vp run @guardian/anveio-web#build
CALENDAR_CASE=contract node src/anveio/web/scripts/calendar-e2e.mjs
```

The December 28, 2026 export also passed a separate offline validation against the [OpenAPI Initiative 3.1 document schema](https://spec.openapis.org/oas/3.1/schema/2026-11-05) using Python `jsonschema` 4.26.0 and Draft 2020-12 checks for the component schemas. No application data or specification was sent to a validation service.

## Reading the personal comparison

The [personal comparison](cal-personal.tsv) includes every operation in Anveio's [personal contract](anveio-v2.json). Of 110 operations, 49 have the same method and path structure in the pinned [Cal.com v2 schema](https://cal.com/docs/api-reference/v2/openapi.json). The other 61 include the one-off composer, invitation links, recovery and guest receipt operations. They use Anveio-specific paths. See the [broader inventory](cal-v2.tsv) for routes beyond the personal contract.

Each matching row gives the reference revision if specified and the two success codes. The codes currently agree across these 49 rows. There are differences in top-level inputs on 43 rows and in success data on 47. For example, the organizer reschedule operation returns HTTP 201 but Anveio preserves the booking UID. A client cannot assume that fields, identifiers, error cases or permissions are interchangeable.

- Read `shared`, `changed`, `cal_only` and `anveio_only` separately for inputs and success data. A dash means no entry. Each field has a declared type. An exclamation point means required. A tilde separates the Cal and Anveio declarations in that order. A vertical bar separates alternatives.
- Path parameters are numbered in path order. `@body` and `@data` show the shape of a request body and the response's `data` member. Data fields are for the object or an array item. Where a response has no explicit `data` member, this report does not infer an envelope. Fields absent from the Anveio contract may still exist in other local routes.
- The pinned Cal.com `getHold` response references its own envelope under `data`. The [reference page](https://cal.com/docs/api-reference/v2/slots/get-reserved-slot) shows an object or null and an empty object in the example. The comparison records `recursive` and leaves the fields unknown.
- The script resolves references and merges properties from `allOf`. For multiple object variants it reads the first standard `oneOf` case. It skips nested properties, conditional rules, headers, authorization, error responses, value sets, pagination envelopes and bounds. A shared name and top-level type can mask behavioral differences. The comparison reads the default contract, including the Anveio question vocabulary, and never calls a hosted API.

The [comparison script](../../src/anveio/web/scripts/calendar-comparison.mjs) runs in the calendar suite. Ordinary offline tests reconstruct the reference projection from the checked-in table. For an independent rebuild use the reviewed OpenAPI source file, which the generator checks against the pinned SHA-256. Run from the repository root after changing the Anveio schema.

```sh
CALENDAR_REFERENCE_OPENAPI=/absolute/path/to/cal-openapi.json \
  CALENDAR_API_DOC=write CALENDAR_COMPARISON=write \
  vp test run src/anveio/web/scripts/calendar.test.mjs -t 'personal API comparison|OpenAPI contract'
vp fmt docs/calendar/anveio-v2.json --write
git diff -- docs/calendar/anveio-v2.json docs/calendar/cal-personal.tsv
```

## Local example

After starting the [private preview](README.md), use a disposable example date in the future. The following commands only call the local process. Save the returned `data.id` as `id` and use one of the available returned instants as `start`. A booking consumes the link.

```sh
base=http://127.0.0.1:4268/calendar/api/v2
owner='x-anveio-workspace: local'
start=$(node -p 'new Date(Math.ceil((Date.now()+86400000)/3600000)*3600000).toISOString()')
id=$(curl -fsS "$base/invites" -H "$owner" -H 'Content-Type: application/json' \
  -d "{\"title\":\"Design review\",\"lengthInMinutes\":30,\"options\":[\"$start\"],\"timeZone\":\"UTC\"}" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).data.id')
curl -fsS "$base/i/$id"
curl -fsS "$base/bookings" -H 'Content-Type: application/json' \
  -d "{\"eventTypeId\":\"$id\",\"start\":\"$start\",\"attendee\":{\"name\":\"Alex\",\"email\":\"alex@example.test\",\"timeZone\":\"UTC\"}}"
curl -fsS "$base/bookings?status=upcoming" -H "$owner"
```

Send JSON objects encoded as UTF-8. Malformed byte sequences and [unpaired UTF-16 surrogates](https://www.rfc-editor.org/rfc/rfc8259.html#section-8.2) in decoded strings or keys return HTTP 400 before any booking is saved. Personalized calendar titles and descriptions have limits of 500 and 8,000 UTF-16 code units respectively. The formatter avoids splitting the last user-perceived character.

Most successful responses have `status: "success"` and `data`. DELETE `me/booking-limits` returns HTTP 204 with an empty body. A paginated list also has `pagination`. Failures have `status: "error"` and an `error` with `code` and `message`. POST creates commonly return 201, including personal private aliases and organizer reschedules. Errors include 400 malformed JSON, 401 organizer required, 403 origin or policy, 404 missing resource, 409 conflict, 410 used or expired link, 412 stale version, 413 body larger than 64 KiB, 415 content type, 422 validation and 503 unavailable. Use JSON request bodies with explicit ISO timestamps including offsets. Scheduling dates and wall times use YYYY-MM-DD and HH:mm with IANA zones.

## Guest calls

Guest moves and cancellations use the receipt header and the last booking version. If a reply is lost or a newer version exists, the browser reads the private receipt again. It never replays the change automatically. An updated receipt after an interrupted request does not generate an embed success event.

The first-party browser bounds each request through the end of the response body. It allows 12 seconds for GET, 20 seconds for other JSON requests and 60 seconds for file uploads. A timeout does not establish whether a write committed. The client automatically tries once more only for a keyed invitation save, reservation, booking or proposal with an uncertain outcome. It reuses the same key, payload and version. An explicit provider failure, a stale version or a user cancellation suppresses this retry.

Guest pages initially use the browser's hour cycle. An explicit 12/24-hour choice saves only the format in local storage when available. It applies to the guest's picker, proposals and receipt, independently of the organizer's choices. The initial zone is the link's locked zone, otherwise an existing attendee zone, a valid `timeZone` or `cal.tz` suggestion, or the device zone. A manual choice on a new booking page is kept in that navigation entry on reload. It does not change the URL or set the zone on the next invitation. A confirmed meeting uses the submitted attendee zone. UTC starts never depend on display format.

A public listing includes a nullable `bookBy` instant. An explicit deadline, a private link limit and the final start minus notice can all shorten a link's effective lifetime. A hold expires at the earliest of its own deadline, the selected start minus notice and the link deadlines. Use `If-Match` with the listing version when reserving to catch stale offers. A fresh hold after expiry requires another availability check. Consuming a single-use link releases its other holds. The custom organizer shortcuts and in-place retry are Anveio choices.

### Different times for a one-off

If none of the options works, a guest with an open personal invitation can POST `i/{id}/alternatives`. Set `If-Match` to the version from GET `i/{id}`. Supply only a `timeZone` (IANA name) and `starts` with one to three distinct whole-minute timestamps in the next 366 days. Include an offset on every timestamp. The response data is `{"received":true}`. It conveys no availability decision. There is no hold, change to the original choices, automatic booking or outgoing email.

A stale or missing version returns 412. Read the invitation again and review its current times. Replaying the same active set after a lost response is safe. Order, offset spelling and zone label do not distinguish identical instants. A fourth distinct active set returns 429. The limit applies to the whole link, regardless of who has the URL. It does not prove who made a suggestion. Reusable links and private aliases do not accept this operation.

GET `invites/{id}/status` and GET `workspace?edit={id}` return `alternatives` to the organizer while suggestions are active. Each includes a group ID, invitation ID, version, submission time, zone and the original list of instants. Check them with `invites/availability` before updating the invitation. Only the owner can replace the offer through PATCH `invites/{id}`. That save rechecks availability. The updated times use the original URL, and a guest still needs to confirm.

Each set becomes inactive after 30 days, after its last suggested time passes or when its version of the invitation changes or closes. Reads omit inactive sets. Subsequent writes remove them from active storage. No guest receipt is issued for suggestions. This Anveio flow is separate from attendee proposals on a reusable link.

### Guest browser tools

The public picker registers three tools in browsers supporting WebMCP. Results contain one `text` item in `content`. Parse that item's `text` as JSON.

| Tool | Input | Result |
| --- | --- | --- |
| `get_event_details` | `{}` | `title`, `durationMinutes` and `timezone`. Anveio adds `proposalCount` on proposal pages. |
| `list_available_times` | `{}` or `{"date":"2027-01-04"}` | With a date, `{date, times}` with UTC ISO starts. Otherwise `{dates: [{date, times}, …]}` for up to seven available dates, in visitor date order. |
| `select_time` | `{"time":"2027-01-04T17:00:00.000Z"}` | Anveio returns the selected `start`, `end` and `confirmationRequired: true`. It adds a proposal choice or opens the visitor's next step with a temporary hold. |

Anveio groups the dates using the page's selected zone. It starts with the viewed month or the first displayed day in the other layouts. One-off pages return the exact offered starts. The date filter can look up any indexed date within the booking window. A missing date yields an empty list. The browser batches reads for nearby days. Changing the date, duration, view, zone or series while a selection is loading can invalidate the request. There is no booking submission tool. Private comparison results, answers, receipts and temporary reservation identifiers are excluded.

### Guest holds and forms

A held choice does not guarantee ownership of the invitation. Other visitors may be reviewing another option. Only the first successful booking consumes the link. A concurrent submission for a different option receives HTTP 410 with code `used`. It cannot see who accepted or which time was chosen.

While a guest fills a direct one-off form, the page checks the public invitation every 20 seconds while visible and on return or reconnect. A network error keeps entered details in place. A confirmed closure removes the form and timer. Checks stop during submission and interrupted receipt recovery, since the guest’s own submission can close the link.

A newer invitation version prompts a check of the existing reservation. Private tags and releasing calendar blocks can change the version with the selected hold still active. A missing hold after a revision instead asks the guest to review the offer. On that explicit action, the page reads it again. If only times or their deadlines changed, the guest can keep the in-memory answers. Other changes start a new form. An old deep link does not auto-select after review. No choice is confirmed automatically.

Back releases the hold. Reload in the same tab restores its remaining lifetime using a reservation reference in session storage. The guest page calculates the countdown from the returned server time. A fresh check first reuses any active hold. Back keeps form answers in memory for that page and listing version. Clear answers or a page reload discards the in-memory form. No form values are saved in application web storage. Parameters in an original prefilled link will still be present after reload.

| Method and resource | Semantics |
| --- | --- |
| GET `public/{username}`, `public/{username}/{slug}`, `i/{id}` | Directory, reusable link, one-off or private alias. Hidden reusable URLs work directly. Private aliases omit the underlying slug and ID. |
| GET `slots` | Supply `eventTypeId`, `username` with `eventTypeSlug`, or `privateLinkId`. Optional `start`, `end`, `timeZone`, `duration`, `format=range`. Date bounds use the event zone and are inclusive. An instant end is exclusive. Output is grouped in the requested zone. |
| POST `slots/reservations` | Same selector, `slotStart`, optional `slotDuration` and `reservationDuration` in minutes. A personal repeating link can also take `recurrenceCount`. Default five-minute hold. GET, PATCH or DELETE by the returned reservation UID. Results include `serverTime` and `expiresAt` for countdowns and `holdVersion` for edits. |
| GET `slots/reservations?reference={id}` | Anveio recovery read. Use the original private UUIDv4 `Idempotency-Key` and listing ID (alias ID for private links). Returns a matching live hold, otherwise 404. |
| POST `bookings` | Same selector, `start`, `attendee` with name, time zone and the required email and/or phone number. Optional `reservationUid`, `guests`, `notes`, `bookingFieldsResponses`, `lengthInMinutes`, `recurrenceCount`, `recurrenceStarts` and `metadata`. Use a unique 16–128 character `Idempotency-Key` for retries within 24 hours. A series returns an array. |
| GET `i/{id}/receipt` | Recovery for an interrupted one-off confirmation in the same tab. See below for both required headers. |
| GET `guest`, `guest/options` | Send the receipt's private `receiptId` in `X-Anveio-Booking`. The browser receipt is `/calendar/booking#<receiptId>`. Reschedule availability uses the same header on `slots`. |
| POST `guest/reschedule`, `guest/cancel` | Same header. Supply a new `start` and optional `reschedulingReason`, or optional `cancellationReason` and `cancelSubsequentBookings`. Use `If-Match` with the displayed version to reject stale changes. |

For large grids, use `GET slots?eventTypeId=…&start=2027-01-01&end=2027-12-31&timeZone=Asia%2FKathmandu&format=days` to list bookable dates in the **visitor's** zone. Request the displayed times separately with the same range and `format=range&displayFrom=2027-01-04&displayDays=7`. The visible window spans 1–7 local dates. These are Anveio extensions. The base range still uses event dates or exact instants and the unpaged response limit remains 12,500 starts. The first-only policy is evaluated before applying the visitor's narrower window.

### Time holds and lost responses

- Guests get five minutes. Only a request with organizer access may specify a different `reservationDuration` between 1 and 10 minutes. This also applies to PATCH. `slotDuration` is the length of the meeting and must be offered by the link.
- Each new hold returns `reservationUid`, `eventTypeId`, `slotStart`, `slotEnd`, `slotDuration`, `reservationDuration` and `reservationUntil`, along with the Anveio fields. `reservationDuration` is the requested number of minutes. The actual deadline `reservationUntil` equals `expiresAt`, which may be earlier due to notice or a closing link. Older live records can omit the requested duration. For a private link `eventTypeId` and `reference` both contain the alias ID. Pass that value as `privateLinkId` on the next write.
- A reservation POST may include a fresh random UUIDv4 `Idempotency-Key`. Repeating the same body and `If-Match` with that key within ten minutes returns the original active hold without extending it. Reuse with changed input or after PATCH, DELETE, expiry or consumption returns 409 in that window. A lookup never creates a hold. Use a separate key to confirm the booking or choose a new time. Keep all key and reservation values out of logs. An expired or mismatched hold on a booking returns 409 with code `reservation_expired` if the link is still open.
- PATCH `slots/reservations/{uid}` atomically replaces a hold. The same UID remains usable and `holdVersion` increases. Send `X-Anveio-Hold-Version` with the last observed revision on PATCH and DELETE to reject an older tab’s change with 412. `If-Match` on PATCH checks the version of the booking link independently. A conflict or stale revision leaves the original hold untouched. If a response is lost, read the current hold by UID before proceeding.
- If both replies to a one-off booking are lost, the guest can look up the receipt without resubmitting the form. This is an Anveio browser extension. For `POST bookings` the first-party booker sends a fresh random UUIDv4 `Idempotency-Key`, includes a valid `reservationUid` in the body, and repeats that exact server-issued hold in `X-Anveio-Reservation`. For ten minutes from the original commit, `GET i/{id}/receipt` with both matching headers returns only the receipt reference and status. The URL alone and either header in isolation yield the same unavailable response. No new booking is written. The browser retains only the attempt references and time in tab storage until confirmation or dismissal. Recovery after reload needs that storage. Keep both header values private and exclude them from logs.

### Review recurring dates

Set `recurrence` on a reusable personal link, for example `{"frequency":"weekly","interval":1,"occurrences":4}`. The frequency may also be `monthly` or `yearly`. The interval is 1–20, the maximum count 2–52. Guests may choose from one date through the configured maximum.

1. POST `slots/reservations` with the selector, `slotStart` and `recurrenceCount`. Inspect `series.timeZone` and `series.meetings`. Each row includes a one-based number, the original local date and time, actual UTC start and end, and flags `changed` and `held`. The first time must be available. Later times may be unavailable. A missing local minute has null instants. The server holds the available dates together until the same deadline.
2. GET `slots/reservations/{uid}/series?occurrence=2&date=2027-01-12` for alternatives. Use a date within three host calendar days of that occurrence's original date. Omit it for the current day of that meeting. Changing the first date starts a new schedule.
3. PATCH `slots/reservations/{uid}/series` using `X-Anveio-Hold-Version` from the latest hold. Send `{"occurrence":2,"start":"2027-01-12T14:00:00Z"}` to choose an offered replacement or set `start` to null to restore the original. Send `{"recurrenceCount":2}` to resize, or `{}` to recheck all dates. Revisions increase on each successful edit. None of these changes extends the deadline. On 412 or an interrupted edit, fetch the hold by UID and review again.
4. Once all rows are held, POST `bookings` with the same selector, the first `start`, `attendee`, `reservationUid`, `recurrenceCount` and the ordered array of UTC timestamps in `recurrenceStarts`. The final write verifies the held list and checks every meeting again in one transaction. Without a series hold, omit `recurrenceStarts` and the server computes the original series without replacements.
5. With multiple receipts, GET `guest/series` using `X-Anveio-Booking` set to 2–52 distinct receipt IDs joined by commas without spaces. Only meetings from one series can be requested. Results follow the header order. A single receipt cannot reveal the rest of a series. The guest page builds one calendar file from confirmed dates and keeps links for the other dates separate.

The host's local clock anchors each repeat. Month ends clamp to the last valid day and then return to the original day when possible. A repeated clock minute defaults to the earlier occurrence on subsequent dates. The first meeting respects the selected instant. Replacements, single-use confirmation data and hold revisions are specific to Anveio.

### Meeting descriptions

A plain `description` is text, up to 2,000 characters. Use `descriptionBlocks` on an event type, invitation or saved draft for formatting. Each block is one line, with a `kind` of `paragraph`, `heading`, `subheading`, `bullet` or `number`. Runs contain nonempty text with optional boolean `bold`, boolean `italic` and a complete HTTPS `href` of up to 500 characters without embedded user information. Empty lines use an empty run array. An example follows.

```json
{
  "descriptionBlocks": [
    {"kind":"heading","runs":[{"text":"Preparation"}]},
    {"kind":"bullet","runs":[{"text":"Bring a sketch.","bold":true}]},
    {"kind":"bullet","runs":[{"text":"Read the "},{"text":"guide","href":"https://guide.example.test/visit"}]}
  ]
}
```

The limit is 80 lines and 200 runs total. The normalized blocks fit within 24 KiB. The ordinary request limit still applies. Blocks take precedence over a plain description. The API derives a text version including bullet or number prefixes and link destinations, subject to the 2,000 character limit. Public listings include both versions. Calendar copies and text-only views use the fallback. PATCH with only `description` to replace both versions. PATCH with `descriptionBlocks: null` to discard formatting and keep the existing plain text. HTML, Markdown and images are never interpreted. Anveio uses its own structured fields.

### Personal meeting locations

Keep the plain `location` string for the simplest meeting. For a choice, leave that field empty and set `locations` on a personal link, one-off or saved draft. Up to six choices are supported. No group seats or team assignments. An empty list clears the choices. An example private list looks like this.

```json
{
  "locations": [
    {"type": "link", "link": "https://meet.example.test/room7", "label": "Online", "public": false},
    {"type": "custom", "location": "Third floor, room 12", "label": "Studio"},
    {"type": "attendeePhone"}
  ]
}
```

Organizer-supplied types are `address` with `address`, `phone` with `phone`, `link` with an HTTPS `link`, or `custom` with `location`. Phone numbers need a country code. Details are private by default. If `public` is true, the detail is displayed unless a label replaces it or the whole link hides locations. All labels are public, up to 100 characters, and must distinguish the choices. Guest-supplied types are `attendeeAddress`, `attendeePhone` and `attendeeDefined`. Only the type and optional label are configured for those.

The public listing projects `locationOptions` with zero-based `index`, `type`, `label` and `hidden`. The latter signals a withheld organizer detail. Choose one on POST `bookings` or `proposals` using a `location` object, for example `{"type":"custom","index":1,"version":1}`. Send the current listing version with the index. Without a hold, a version is required if several choices share the same type. A single organizer choice needs no response. For a guest-provided choice also include the appropriate `address`, `phone` or `location` field. The server rejects replacement organizer details supplied by a guest.

Only the chosen value goes on a confirmed booking. The guest's private receipt shows the withheld label during approval even if the host updates the parent. A move keeps the location. Each booking in a series uses the same selection. To update a booking, the organizer can PATCH `bookings/{uid}/location` with `If-Match` set to its version. Send `{"location":{"type":"link","link":"https://meet.example.test/room"},"notifyHosts":false}` or a plain string in `location`. Send an empty string to clear it. Typed input accepts each concrete organizer or guest kind with the corresponding detail field, without a label, visibility flag or index. A guest sees a changed location only on an accepted booking. The change applies to other active seats in the same session. It does not affect the original link, send mail or update external calendar copies. Leave `notifyHosts` unset or false. Provider types and notification requests are rejected. The index, public labels, `custom` location input and version rules are Anveio extensions. This code never creates conference links.

## Organizer calls

Send the organizer token in the `Authorization` header using the Bearer scheme only to `https://anveio.com/calendar/api/v2/` endpoints. Do not follow redirects with credentials. Use `X-Anveio-Workspace: local` only in your loopback preview. Public guest requests need neither. Production writes affect the real calendar.

- GET `me/onboarding` returns `username` and `completedOnboarding`. PATCH accepts a personal username and/or `completedOnboarding: true`. Completion cannot be reset. Guardian uses the same rules as the public profile, up to 70 lowercase letters, digits or separating hyphens. Changing a username changes that profile path and all its normal public booking URLs. Existing one-off IDs stay valid. The optional interface at `/calendar/setup` uses GET `workspace?view=setup` and sends the opaque `setup.version` as `If-Match` when it extends PATCH with `setup: {name, timeZone, scheduleTimeZone, availability?}`. Set `completedOnboarding: true` for that atomic save. Omitting availability preserves weekly hours. Existing overrides and booking instants remain in place. These extra fields are specific to Anveio.
- GET `me/invite-defaults` is a private Anveio extension. It returns `{version,settings}` starting at version 0 with null settings. Replace the settings with PUT using an `If-Match` version header. DELETE restores standard defaults. Both operations advance the version. Supported fields are `title`, `lengthInMinutes`, `location`, `holdOptions`, `allowGuests`, `requireApproval`, `h24`, `minimumBookingNotice`, `beforeEventBuffer`, `afterEventBuffer`. New UI drafts read them via `workspace?view=composer`. A saved location starts masked, and approval translates to the usual confirmation policy. Existing links, template starts and programmatic POST requests are independent.
- POST `workspace/links` reads an organizer's links. Supply a JSON object with optional `page` (starts at 1), `search` (title, slug or tag substring), `tag` (exact tag) and `scope` (`all`, `oneOff`, `reusable`, `open` or `closed`). The server filters, sorts newest first with ID as a tiebreaker and returns up to 25 entries plus the matched total, current page and list of tag names. Pages past the end return the last page. Search text belongs in the body and does not appear in the URL. This operation never modifies the calendar.
- POST `workspace/search` accepts only `{search}` with 1–200 characters after trimming. It searches link titles, slugs and tags, plus booking titles, tags and the primary guest’s name, email or phone. Matching uses a case-insensitive substring within one field. It returns `totalLinks`, `totalBookings`, up to eight unconsumed links by creation date and up to eight bookings by last update, newest first. Booking matches include the name, UID, title, start and status. They omit email, phone, replies, notes and receipt ID. The search field stays in the request body. Opening the empty search dialog makes no catalog request.
- GET `workspace?view=availability` returns the owner’s schedules, busy intervals and time off. The `apps` view supplies a schedule menu for Calendars. The `settings` view includes the profile, schedule menu and default calendar invitation rule. Contacts uses `summary` and fetches its records separately. None of these views includes booking history.
- GET `workspace?view=links` returns the first unfiltered page of organizer-facing link summaries. A used one-off may have a `bookingStatus`. This view omits the booking, attendee, receipt, alias and full meeting settings. GET `workspace?view=linkEditor&edit={id}` loads the selected event, its aliases and settings needed for editing and sharing. Omit `edit` for the new-link editor with reusable templates and no private aliases. The short form `workspace?edit={id}` returns the reusable editor for a reusable link or the one-off composer for a personal invitation.
- GET `workspace?view=home` returns private counts for today's remaining meetings, upcoming meetings, approval requests and enabled reusable links. `next` holds up to six summaries with UID, title, start, end and attendee name. Booking answers and private links are excluded.
- GET `workspace?view=appointment&uid={bookingUid}` returns the owner's full booking and the settings needed to review it. If it has seats, `bookings` has just the roster for that session with identifiers, contact labels, status and version. No other receipts, calendar entries or meeting notes are included. Unknown booking UIDs return 404. A receipt ID cannot substitute for a booking UID.
- GET `workspace?view=composer&template={id}` is an owner-only Anveio extension for personal one-off invites. Returns the ordinary composer profile and pending count plus `template`. The template contains the title, organizer, duration, time zone, notice, buffers, form definitions and settings for approval, extra guests, hiding the location and holding times. Review any free text before reuse. Rules using individual email addresses disable reuse (`canReuse: false` in status, 422 from the template endpoint). Domain-only rules are retained. Dates, link identifiers, meetings, responses, guest lists, calendar choices, location, description and deadline are excluded. Preview new options without the old `eventTypeId` and submit them together with the reviewed settings as a new POST. The original link keeps its status and reservations.
- GET `invites/{id}/status` is an Anveio owner-only read. Open choices include current availability and restriction codes. States include `open`, `paused`, `expired`, `pending`, `accepted`, `reschedule`, `cancelled`, `rejected` and `used`. A guest selection that has reached booking returns only the name, meeting UID, recorded attendee zone as `guestTimeZone` and current interval. The guest’s edit receipt, notes, email, location and any temporary hold ID are omitted. The page at `/calendar/invitation/{id}` refreshes while visible. Share only `/calendar/i/{id}`.
- GET `invites/week` checks a whole seven-day grid using the one-off draft settings described below. Supply `from` as the first calendar date in `timeZone`, `lengthInMinutes` and optionally `interval` of 15, 30 (default) or 60 minutes. The week must intersect the next two years. Each real start has a UTC instant, an `available` flag, a separate `withinHours` flag and restriction codes. The result omits nonexistent local times and includes each real occurrence of a repeated time. It excludes private booking and calendar text. The read itself holds nothing.
- GET `invites/suggestions` searches one-off organizer hours. Supply `from` as a date, `days` from 1–28 (default 14) and `interval` in 15, 30 or 60 minutes (default 30). The range is in the organizer's selected `timeZone`, within today and 730 days ahead. The duration, buffer, notice and edit fields match the draft check below. Repeat `selected` for up to two hand-picked instants. It excludes meetings overlapping those times. Optional `guestTimeZone`, `guestStart` and `guestEnd` (default 09:00 and 17:00), and `guestWeekdays` (default true) require the entire meeting to fit within the specified guest day and hours. No guest identity or calendar is requested. The response includes `starts`, an editable subset `recommended`, the organizer display and working-hours zones, and `incomplete` for a short import window. No reservations are written. This Anveio extension is private. Manually selected one-off times may still be outside working hours.
- To preview a replacement, add `bookingUid` to the owner-only `invites/availability` query with that booking’s `eventTypeId` and `lengthInMinutes`. The server uses the saved rules, ignores only this booking’s time and buffers and rejects its original start. This does not cancel or reserve anything.
- GET `invites/availability` checks a draft without reserving anything. Repeat `start` up to 48 times with distinct instants on whole minutes and supply `lengthInMinutes`. Optional `timeZone`, `minimumBookingNotice`, `beforeEventBuffer` and `afterEventBuffer` change the draft. Pass `eventTypeId` when editing an existing personal invite to include its schedule and limits and ignore its own option holds. Each result contains `start`, `available`, advisory `withinHours` and `restrictions`. GET `invites/availability/open` batches decisions for the organizer’s open one-off links. These Anveio extensions are private. Creating or editing a link always rechecks the start times.
- POST `invites` accepts one to three unique `options`, `title`, `lengthInMinutes`, optional `timeZone`, `organizerName`, `description`, `location`, `expiresAt` and policies. The UI URL is `/calendar/i/{id}`. Specific choices bypass weekly hours, with conflicts, notice and limits still checked. Personal one-off invitations created via `POST invites` default to `holdOptions: true`. Each available choice and its buffers block other Anveio links until that choice's notice cutoff, invite deadline, pause, deletion, or acceptance of any option. The organizer can opt out on creation or send `PATCH invites/{id}` with only `{"holdOptions":false}` to free the remaining times without changing the URL or interrupting a guest filling in a form. Concurrent changes support `If-Match`. Guest form reservations still expire separately. This does not write to an external calendar.
- For a new invitation or an edit, send a unique 16–128 character `Idempotency-Key`. For up to 24 hours, an identical POST or PATCH with the same JSON, version headers and key returns that saved invitation. Use the organizer-only GET `invites/recovery` with the same header after losing a response. An unknown key returns 404. Changed requests, later revisions, accepted and expired links return 409. Deleted links return 410. Retrying a failed validation or conflicting time does not consume the key.
- POST `event-types` makes reusable links. GET, PATCH or DELETE by ID. The public URL is `/calendar/p/{username}/{slug}`. Subresources include `booking-fields`, `scheduling-config` and `private-links`. Alias usage limits count successful new bookings, including pending requests. Cancelling does not reopen a one-off.
- GET or POST `event-types/{id}/private-links`. The response includes `linkId`, `bookingUrl`, `usageCount`, `isExpired` and `version`. The URL uses the configured Anveio origin or the private loopback server. `isExpired` reports a use limit or elapsed deadline, including an earlier parent deadline. Pausing the parent also prevents bookings. The default maximum is one. Set `maxUsageCount` to -1 for unlimited uses. With `cal-api-version: 2024-09-04`, creating a link with only an expiry allows unlimited bookings until that date. Setting an explicit maximum avoids ambiguity.
- On POST, `If-Match` refers to the parent version. For PATCH or DELETE append `/{linkId}` and use the private link's own version. Edits and successful bookings each advance that revision. Both editing and deleting release that link's holds. They preserve existing bookings. POST and PATCH support a 24-hour `Idempotency-Key`. Repeating an identical request returns the saved link at that revision, including an intentional closure. A later edit or use returns 409. A deleted link returns 410. The one-off draft recovery endpoint cannot look up these keys.
- POST `event-types/{id}/private-links` with `{"timeOptions":{"starts":["2030-01-07T17:00:00Z","2030-01-08T18:00:00Z"],"lengthInMinutes":30}}` to restrict a non-repeating link to one through three available, distinct starts. Replace example dates with real slots inside the current booking window. This Anveio extension requires `maxUsageCount: 1` (the default). The returned ID gives the public path `/calendar/i/{id}`. All restrictions, parent settings, conflicts and notice are rechecked. Existing booking holders retain only their original choices when they reschedule. See [sharing](embedding.md) for the unrestricted alternative.
- Manage the profile via `me`, `me/booking-limits`, `me/ooo`. Manage `schedules` with weekly availability and date-specific overrides. An override of 00:00–00:00 closes the day. `hosts` and `busy` manage local resources and blocks.
- GET or PATCH `event-types/{id}/calendar-invites` reads or changes host and guest descriptions independently. Each `host` or `guest` object takes `mode` (`inherit`, `standard` or `custom`) and a `template` for custom text. Inheritance follows the workspace default and then falls back to the standard description. Examples of substitutions include `{ATTENDEE_FIRST_NAME}`, `{EVENT_DATE}`, `{EVENT_TIME}` and `{LOCATION}`. The public listing omits these rules. The guest receipt uses only the guest description. GET `event-types/{id}/history` shows timestamps, versions and changed fields.
- GET `bookings` accepts `status`, `eventTypeId`, `attendeeEmail`, `attendeeName`, `afterStart`, `beforeEnd`, sort, cursor and limit. Use a booking UID for management. Actions include confirm, decline, reschedule, request-reschedule, cancel, guests, attendees, mark-absent, location, note and calendar-links. POST `insights/bookings/{kpi-stats,event-trends,average-duration,members}` for summaries.

### Personal queries

- GET `me` returns the private owner's `timeFormat` (12 or 24) and the current `defaultScheduleId` (a schedule UUID). PATCH either field alone or together. The default schedule is derived from the schedule table. A change advances the two affected schedule revisions, which protects older schedule editors. A missing or invalid ID leaves the entire profile unchanged. The organizer clock is a display choice. One-off drafts and explicit one-off defaults take precedence, and visitor clocks remain independent.
- PATCH `me` with a full English weekday as `weekStart`. The account preference applies to the weekly booking quota, date filters, calendar views and schedule editor. A link can override `weekStart` for its booking page and its own weekly limits. Set the override to null to inherit the default again. Existing booking instants stay fixed.

- GET `event-types?username=anveio&eventSlug=design-review&sortCreatedAt=desc` filters reusable links by the exact personal handle and slug. With the `cal-api-version` header set to `2026-06-12`, supply the username when filtering by slug. Both sort directions are supported. Multiple usernames and organization filters return 422. Access stays private. Public directory clients use `public/{username}`.
- GET `me/ooo?sortStart=asc&sortEnd=desc&skip=0&take=25` sorts by start and uses end as a tiebreaker if supplied. Either sort can be omitted. The default and maximum page length is 250. An empty page ends the list. Unlike `bookings`, this result has no cursor.
- GET `schedules/default` reads the current default. PATCH `me/booking-limits` with any subset of `perDay`, `perWeek`, `perMonth` and `perYear`. Use null or 0 to remove one limit. A cleared interval returns 0. DELETE clears all four.
- GET `slots?bookingUidToReschedule={uid}&format=range` checks the booking's link without treating that booking as a conflict. An organizer can use the UID. A guest must also send the matching private receipt in `X-Anveio-Booking`. A receipt always applies guest limits, including private-link choices. The original time can appear when still eligible. The guest day picker omits it because a move needs a different start. Use `If-Match` to guard against a stale revision. A consumed invitation stays closed.
- Public GET `timezones?search=New+York&limit=5` searches runtime IANA names and their final location component. The default response contains zone names. Add `format=cities` to receive `city` and `timezone` pairs instead. Names with spaces and underscores are equivalent. Search recognizes current and older spellings for 19 IANA changes, including Kolkata and Calcutta, when supported by the runtime. Stored time zones are preserved. Results omit population, region and country metadata. Omit the limit for all matches or pass 1 to 250.

### Booking windows for reusable links

For a personal reusable link, send `bookingWindow` on POST `event-types` or PATCH `event-types/{id}`. Dates use the link time zone even when the visitor selects a different display zone.

| Example value | Behavior |
| --- | --- |
| `{"type":"calendarDays","value":14}` | Today through day 14, including today. Maximum 366. |
| `{"type":"businessDays","value":5}` | Through the fifth weekday, including today if it is a weekday. Maximum 260. Holidays receive no special treatment. |
| `{"type":"calendarDays","value":3,"rolling":true}` | Through the third date with an opening for the requested duration. Search up to 61 days, including today. Maximum 61. |
| `{"type":"businessDays","value":3,"rolling":true}` | Count only weekdays with openings. In both weekday modes weekend openings within the resulting range remain available. |
| `{"type":"range","value":["2030-01-07","2030-01-11"]}` | Inclusive local dates, one to 366 days. A closed range has no openings. |
| `{"disabled":true}` | No link cutoff. The page and default slot query load up to one year. Explicit slot queries can address later dates through 2099. |

An active window replaces `from`, `to` and `windowDays`. To restore the original day-count controls, send `{"bookingWindow":null,"from":null,"to":null,"windowDays":60}`. A rolling window counts qualifying dates from today independently of the caller's requested subrange. Booking limits, notice, holds, busy times and remaining seats affect that count. A reserved choice can still be accepted if an earlier date reopens. Conflicts are rechecked. The window controls the first start of a series. An explicit end date also bounds repeats.

For the layout, send `bookerLayouts` with a `defaultLayout` and a unique list of `enabledLayouts` containing the default. Use one of this object or `layouts`. The normalized list starts with the default. `calendarInvites` is a write input on the event type. Read the description rules with its private `calendar-invites` resource. For `seats`, `recurrence`, `confirmationPolicy`, `bookingLimitsCount` and `bookingLimitsDuration`, the server also accepts `{"disabled":true}` to clear that setting. Do not include other fields in a reset.

### Personal profile photo

PATCH `me` can add or replace `avatarUrl` with a base64 data URL. Use `data:image/jpeg;base64,`, `data:image/png;base64,` or `data:image/webp;base64,` followed by the encoded image, up to 40 KiB after decoding. Set `previousAvatarUrl` to the current public path from GET `me` or null when none exists. To remove the picture, send that path in `previousAvatarUrl` and null in `avatarUrl`. A stale replacement returns 412. Retrieve the current profile and review it before trying again. Ordinary profile edits omit both fields.

The browser accepts a local photo up to 8 MiB and 16 megapixels, with sides no longer than 8,192 pixels. It sends only the selected 256-pixel square on save. API callers supply the crop, within the standard 64 KiB JSON request limit and 2,048 pixels per side. The server decodes the image, respects orientation, fits it within 512 pixels and re-encodes it as WebP. It never fetches a remote URL. Only a normalized path is stored on the profile. The resource row and image bytes change in one transaction.

GET `profile-images/{id}` returns the current WebP image with a no-store response. Both old and unknown identifiers return 404. A link with a different organizer name omits the photo. Your profile and personal pages using your public name still expose the same picture.

### Personal appearance

PATCH `me` with `theme` for the dashboard. For public pages send a complete `bookingAppearance` object. For example, this sets a light dashboard and dark guest pages.

```json
{
  "theme": "light",
  "bookingAppearance": {
    "theme": "dark",
    "layouts": ["week", "column"],
    "cornerStyle": "sharp",
    "brandColors": { "light": "#4441a3", "dark": "#e4b3ff" }
  }
}
```

Both themes take `system`, `light` or `dark`. Corners are `rounded` or `sharp`. Include one to three distinct layouts from `month`, `week` and `column`. The first opens by default. Omit `brandColors` to restore Anveio accents. Custom colors require both six-digit hex strings. The server checks each unrounded contrast ratio against the button label and secondary backgrounds before saving. A value below 4.5 returns 422.

With no saved appearance, the old theme applies to both surfaces until the first dashboard-only edit. That edit preserves the existing public theme. The personal profile page, booking page, one-off preview and guest receipt use the public theme. The browser can also apply explicit embed overrides. A one-off always shows its exact options.

New personal links inherit layouts unless you supply `layouts` or `bookerLayouts` or set `inheritLayouts` to false. Updating the layout explicitly ends inheritance unless you also send `inheritLayouts: true`. PATCH with `{"inheritLayouts":true}` to resume following the account. Old links retain their previous layouts. GET `event-types/{id}` returns the effective list. Changing a profile preference does not increment every link version.

### Private scheduling tags

Include `tags` on one-off invitations or reusable links. A tag-only PATCH to `invites/{id}` or `event-types/{id}` preserves outstanding reservations and proposals for the current revision. The changes are organizer metadata. They do not update meetings that were already booked. A later booking starts with a copy of the current labels.

POST `bookings/{uid}/tags` with `{"tags":["Project visit","In review"]}` to replace the organizer's labels, or use an empty array to clear them. The maximum is 16 labels with up to 40 characters each. Names are trimmed and compared case-insensitively, keeping the first spelling of duplicates. Pass the current item version in `If-Match` to detect concurrent edits. The labels stay with a moved meeting and do not appear on the guest receipt. Contact tags are separate.

GET `bookings`, `invites` and `event-types` accept one exact `tag` query. A saved booking view accepts a multiSelect filter with id `tags` and matches any selected label. These are Anveio extensions.

### One private invitation draft

The owner may keep one unfinished invitation. `GET me/invite-draft` returns `{version,draft}`. Version starts at zero. The draft is null until saved. A saved draft includes `contents`, `savedAt` and `deleteAfter`. Only the owner can retrieve its contents. The ordinary composer query reveals only a revision and availability indicator once the draft has been used.

- `PUT me/invite-draft` accepts the `DraftContents` schema in the [contract](anveio-v2.json). Supply an `invitation` with title, organizerName, timeZone, lengthInMinutes, holdOptions and an array of zero to three distinct options. Include the current selected `day`, `h24` and optional comparison zone. A draft may contain unfinished names or old choices. It cannot contain guest responses or underlying calendar identifiers.
- `DELETE me/invite-draft` discards it. Both PUT and DELETE require `If-Match` with the current version. Repeating an identical save after a lost response leaves the draft and expiration unchanged. Missing and conflicting revisions return 412.
- `POST invites` accepts the full reviewed invitation with an optional top-level `draftVersion`. When supplied, the draft is cleared only if creation succeeds at the matching version. The new link always checks availability again. A replay of a successful save with the original idempotency key cannot clear a later draft. Creating an unrelated link without a draft version leaves the private copy intact.

Each changed save gives the draft 30 days. Expired content becomes unavailable on reads and is pruned on subsequent writes. The remaining version protects against late updates. A draft does not hold time or add an event to the calendar. No message goes out.

### Private booking activity

- `GET me/activity?view=count` returns the number of unread changes as `data.unread`. No names, times or booking identifiers are sent. The organizer page reads it when it opens and every 30 seconds while visible. This never extends a sign-in session.
- `GET me/activity` returns `{ unread, page, pages, total, items }`. Use `view=all` (default) or `view=unread`, plus optional `limit` (1–50, default 15) and a 1-based `page`. A high page is clamped to the last available one. Items include the latest guest action and timestamp, the corresponding booking UID or proposal ID, the change version, read flag, current title, attendee name and current status. Bookings include the current time range. Guest moves also show the previous start. Use the normal booking or proposal endpoint to get full details. The availability of proposal times can change. For an anonymous suggestion, the kind is `alternatives`, the action is `suggested`, the name is the generic label `Guest` and `eventTypeId` identifies the invitation to review.
- `PATCH me/activity` takes `{ "seen": [{ "id": "<id from the list>", "version": 1 }] }` with one to 50 distinct markers. Use the item's returned version. The result contains `matched`, `skipped` and the new unread count. Replaying the same mark is safe. If a guest changes the meeting while it is being reviewed, an old marker is skipped. Refresh the list. Reading the list, opening a booking or dismissing the dialog does not mark anything read.

Each activity entry is a small private record stored in the same transaction as the guest change. A later guest action supersedes that entry. The list covers guest bookings on the owner's time, moves, cancellations, submitted or withdrawn proposals and active one-off suggestions. Organizer edits change the displayed current state and never create a guest notification. Booking changes that predate this feature have no entry. Activity expires after 30 days and is pruned on subsequent writes. The booking records and their histories are separate. This is a web inbox for one owner with no email or push service.

### Owner sessions

The live service accepts the Calendar organizer token. A Cal.com or Google login cannot unlock the workspace. The loopback preview never accepts a login or session cookie.

The [tenant service](deployment.md) verifies the canonical host and forwarded HTTPS scheme on its isolated ingress. The optional PostgreSQL mode requires HTTPS at the request URL. The [two-process test](README.md#two-app-processes-and-a-postgresql-restart) checks this boundary separately.

- On the canonical HTTPS origin, the browser sends `X-Anveio-Workspace: owner` on private requests. Writes require the matching `Origin`. `POST session` additionally authenticates with the existing owner bearer and sets a host-only, Secure, HttpOnly, SameSite=Strict cookie restricted to the Calendar API path. The token is excluded from URLs, JSON and browser storage.
- `GET session` checks the browser session. `PUT session` records activity. The page renews the idle deadline on keyboard or pointer interaction, at most once every two minutes. Background availability polling leaves that deadline untouched. Sessions expire after 30 minutes of inactivity or eight hours total. Up to five browser sessions can coexist. Only session digests and deadlines are persisted. Rotation of the configured owner digest renders the old sessions unusable.
- `DELETE session` revokes this session. Browser tabs listen for a sign-out and recheck access. Guest requests omit cookies and the organizer header. A signed-in organizer submitting a public form still gets the ordinary guest response.

The [deployment record](verification.md) separates live HTTPS checks from the synthetic browser run. Session design references include [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [request origin and header checks](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) and [browser cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie).

### Schedules

Create a dates-only schedule with `POST schedules` and an empty `availability` array. Omission means weekday defaults. Each override is a date in that schedule’s zone plus a start and end wall time. Multiple disjoint periods can share the date. An entry with both times `00:00` closes a whole day. Use `24:00` to end at midnight. Dates before the schedule's current local day stay available in the editor’s archive. Schedule changes leave existing bookings intact. Send the returned `version` as `If-Match` on PATCH or DELETE to detect conflicting edits including default changes.

### Time off and guest notices

POST `workspace/time-off` accepts `{start,end,scheduleId?}` in JSON. Both dates are inclusive, using the affected schedules’ time zones. It returns the impacted active personal meetings (including the primary guest's name), unexpired invitation options outside the minimum notice window and a `revision`. An offered time can have other conflicts. This is a private read and does not move bookings or block dates.

For the same dates and scope, send that revision in `X-Anveio-Time-Off-Review` on POST `me/ooo` or PATCH `me/ooo/{id}` to check the impact again during the write. A mismatch returns 409 with `review_changed`. Fetch another review and inspect the changes before retrying. This optional header is distinct from `If-Match` on the absence itself. Replaying a previously created identical closure returns the existing entry.

Use `POST me/ooo` for inclusive dates in each affected schedule's zone. `scheduleId` limits the block to one schedule. The optional `reason` and `notes` fields are organizer data. They are never used to fill a public message. Omit `notice` to keep the whole entry private. To publish a separate message, supply an object as in this example.

```json
{
  "start": "2028-01-03",
  "end": "2028-01-04",
  "reason": "Office maintenance",
  "notice": {"reason":"public_holiday","note":"Back on Wednesday"}
}
```

Public reasons are `unspecified`, `vacation`, `travel`, `sick` and `public_holiday`. A public message can be empty and is limited to 280 characters on one line. A retry with the same schedule, dates, private text and notice returns the identical entry while it exists. Use `PATCH me/ooo/{id}` with `{"notice":null}` to hide the notice and retain the block. Use `DELETE` to remove the block too. Pass the current version as `If-Match` on both operations. It is required if the saved or proposed record has a public notice. A record from before versioning starts at version 1.

Only a direct personal reusable booking page projects notices. Its `absences` array uses UTC start and exclusive end timestamps clipped to the link's date horizon. It omits private text, appointment details, schedule and absence identifiers. One-offs, private aliases, directories and team links do not receive that array. An unsent organizer workflow preview may include the private reason.

### Personal travel

`GET me/travel-schedules` returns the saved default schedule ID, base zone, active zone and an ordered list of active and upcoming trips. Create one with `POST me/travel-schedules`. For example, a trip could have this body.

```json
{"timeZone":"America/New_York","startDate":"2028-12-07","endDate":"2028-12-11"}
```

Both dates are inclusive in the destination zone. A null last day keeps the trip open. Use `GET`, `PATCH` or `DELETE` on `me/travel-schedules/{id}`. Changes and removal require the trip's current version in `If-Match`. Overlapping dates or actual intervals return 409. A missing or stale revision returns 412. A new first day before today in the base zone, an elapsed stay, a skipped boundary date or a reversed range returns 422. The saved start of an ongoing trip may remain unchanged. An ended trip leaves the list. The data store retains enough history for a return across the date line and prunes old trips on later writes.

Each trip replaces the default personal schedule's working hours for those date labels. No home hours are offered during the trip's actual interval. A meeting must fit a single working window. Schedule and profile records, other schedules, link date limits, away dates, recurring anchors, busy periods, explicit one-off instants and accepted bookings retain their original meaning. The organizer composer receives a limited date and zone projection. Public bookers receive availability without the trip records.

## Contacts and local rules

- `contacts` supports creation, search, favorites and tag filters. Read the contact's `history` and `note` by ID. Save a tag with `contacts/tags`. Use `contacts/suggestions` and `contacts/recently-met` to find attendees. A dismissal affects suggestions only.
- `workflows` uses a name, activation, trigger and ordered steps. An `activation` chooses all links with `isActiveOnAllEventTypes` or lists `activeOnEventTypeIds`. A trigger has a `type` and for timed events an `offset` with `value` and `unit`. Use the workflow's `condition-fields` endpoint to inspect filter options. This implementation evaluates sequential conditions and renders message variables as plain text. Contact steps save locally on immediate triggers only.
- `webhooks` and `event-types/{id}/webhooks` accept `active`, `subscriberUrl`, `triggers`, and optional `payloadTemplate`. Store no credentials. The private `outbox` records local previews. Query by `status` (scheduled, preview or cancelled) or `sourceId`. The workspace webhook's `deliveries` subresource reports zero attempts. A preview becomes due based on its timestamp. Disabling or editing a rule retires its future previews. New rules apply to subsequent matching activity. No background worker sends data.

## Fixed-time events

- POST `events` with `title`, `timeZone`, `startTime` and `endTime` creates a draft. For a series, supply `kind: "series"` with `repeat` (frequency and count) or `additionalSessions`. Fields include visibility, capacity, optional waitlist, approval, registration times, guest list, locations, schedule and registration questions. See [event schemas](../../src/anveio/web/src/calendar/eventModel.ts).
- POST `events/{id}/publish` opens the registration page in the local workspace. This checks meeting conflicts and blocks the host's time. Manage sessions, locations, coordinates, history, bookings, registration counts, approvals and check-ins under that event. A cancellation releases future time.
- GET `e/{slug}` omits private registration details. POST `e/{slug}/register` with an attendee and, when applicable, a session ID, location ID and answers. A confirmed guest's online location appears on the private receipt. GET `rsvp` with `X-Anveio-Registration` from the receipt fragment. POST `rsvp/confirm` to accept an offered seat or `rsvp/cancel` to release a place.
- A released seat is held for the longest-waiting eligible guest, for up to ten minutes and no later than the session start. The API advances elapsed offers on demand using each deadline, with changes persisted on the next successful write. There is no delivery worker. Recipients need to retain their private receipt. Pending approvals do not consume confirmed capacity. Confirmed and offered places do.

## Routing

- The organizer can GET or POST `routing-forms`, GET, PATCH or DELETE `routing-forms/{id}`, and GET its `history` and `responses`. The local model has a name, slug, optional description, enabled flag, question fields, ordered routes and a required fallback. Editing invalidates old unbooked handoffs. Forms with submissions can be paused and retain their history.
- A route has a name, a group of comparisons and an action. The first match wins. The fallback is an action. Use `{ "type": "eventTypeRedirectUrl", "eventTypeId": "…", "hostIds": [] }` for a reusable link, optionally restricted to eligible round-robin hosts. Use `customPageMessage` or `externalRedirectUrl` with a string `value` for a message or HTTPS destination.
- POST `routing-forms/preview` with `{form, answers}` to test a draft. POST `routing-forms/{id}/calculate-slots` with a direct field-to-answer map and the slots query parameters. Append `/with-host/{hostId}` to choose an eligible host. These organizer operations never store a submission.
- The public page is `/calendar/r/{slug}`. GET `r/{slug}` returns only the current questions and presentation. POST `r/{slug}` with `{version,answers}` records a response. Booking destinations include a listing and `routing.responseId`. Pass the ID by `X-Anveio-Routing` on slots and by `routingFormResponseId` on hold and booking. It is scoped to a link and form version, valid for 24 hours and consumed by a successful booking transaction. The UI keeps only the reference in session storage. A reload resumes the picker without restoring personal answers.
- GET `bookings/{uid}/routing-trace` to inspect decisions and assignment privately. POST `insights/routings/{forms-by-status,form-responses,failed-bookings-by-field,routed-to-per-period}` with scope `user`, inclusive UTC date bounds `startDate` and `endDate`, and optionally `routingFormId`. The field-only reports `form-field-options` and `form-response-headers` take scope and optional form ID. A submission with any booking counts as converted even if the meeting was later cancelled. Per-period counts include each booked occurrence and each assigned host.

## Organizer host controls

- GET `event-types/{id}/troubleshoot?start=…&duration=…` for the per-host decision at one instant. Optional `bookingUid` excludes the appointment being moved. GET `slots/host-override-options/{eventTypeId}` lists local host identifiers. A personal link uses `owner`. Pass `search` to filter by name or username and `afterUserId` to continue after a matching ID. A page returns at most 50 hosts.
- GET `slots/with-host/{hostId}` for normal times. POST `bookings/with-host/{hostId}` with the usual creation body or append `/{bookingUid}/reschedule` to move. Reserving, confirming and moving still evaluate routing eligibility.
- GET `slots/host-overrides/{hostId}` or POST `routing-forms/{id}/calculate-host-override-slots/{hostId}` to inspect exceptions. POST `bookings/force/{hostId}` or `bookings/force/{hostId}/{bookingUid}/reschedule` to apply an exception. Only these organizer routes relax hours, start interval, notice and first-time display. Optional flags `allowBookingOutOfBounds`, `allowConflicts` and `skipBookingLimits` can also relax the date window, blocks and buffers, and aggregate count or duration limits for the chosen host. Existing appointments, active holds, capacity, one-off choices, explicit absences, published events, routing and other mandatory hosts stay enforced. These are local scheduling rules.
- GET `bookings/{uid}/availability-overrides` for private history, with `after` and `afterId` for the next page. GET `bookings/{uid}/reassignment-options` to check other eligible round-robin hosts. POST `bookings/{uid}/reassign` with optional `userUuid` and `reason`, or append `/{hostId}`. Only upcoming accepted round-robin bookings can be reassigned. The UID remains stable.

### Book on behalf of a guest

The private page at `/calendar/book/{eventTypeId}` loads `GET event-types/{id}/host-booking` and sends no prefilled visitor or organizer data. It supports enabled, personal, instant-confirmation links for one meeting. One-off offers, guest proposals, approval, seats and recurring events retain their separate flows.

1. Read the selected day with `GET slots/with-host/owner` or `GET slots/host-overrides/owner`. Use `format=range`, `eventTypeId`, `start`, `end`, `duration` and `timeZone`. The latter endpoint accepts the three flags above. To check a typed time, pass `overrideHost=owner` and the same flags to the troubleshooter. Check the host's `available` and `bypassed` fields.
2. On an exception, display every reason and require explicit review. Submit to the corresponding organizer endpoint with the link version in `If-Match` and a unique `Idempotency-Key`. The force endpoint accepts an optional `expectedOverrides` list of codes. Send the exact set reviewed, even when empty. A changed set returns 409, and a changed link returns 412. The page checks again on the next selection.
3. A successful create or reschedule returns 201. Either operation supports a 24-hour idempotency key. Replaying an identical write returns the current booking state. A different write with that key returns 409. A force request with `cal-api-version: 2026-02-25` requires a UUID as the key. Private history records the actual restrictions, including the empty set when a force booking met all ordinary rules. No email or invitation is sent.

## Booking views

The organizer opens `GET workspace?view=bookings` for filter choices, saved views, tags, open invitation summaries and pending proposal counts and labels. This view excludes booking records, proposal answers, notes and receipts. For up to 50 links the selector lists all titles. Beyond that it starts with the latest 25. Use `POST workspace/links` for older links. Open `GET workspace?view=appointment&uid={bookingUid}` or `GET proposals/{id}` for details.

`POST workspace/bookings` is a private read. Send the search terms and criteria only in its JSON body. It supports two views.

- `{"view":"list","filters":[{"id":"category","type":"singleSelect","value":"Past"}],"sorting":[{"id":"startTime","direction":"desc"}],"pageSize":10,"page":1}` returns ten past meetings, newest first. Filters and sorting run before paging. The page starts at one and clamps to the last available page. The default size is 10 and the maximum is 250. List and home rows include the attendee’s recorded IANA zone in `guestTimeZone`. Calendar entries use `attendee.timeZone`. Without filters it returns all statuses. Use the criteria from a saved view, excluding its identity and metadata. Set `columnVisibility` flags for `attendeeEmail`, `hosts` or `location` to include the contact (email or phone), host names or meeting location. The `selectedLinks` list includes labels for filtered IDs even if they are outside the initial link menu.
- `{"view":"calendar","span":"Week","date":"2027-03-14"}` returns active meetings intersecting that period and settings for drawing and moving them. Choose `Day`, `Week` or `Month`. The first day of the week and dates follow the organizer's preferences. A month includes the partial weeks surrounding it. For one link, set `link` to its UUID. Set `cancelled` to true to include declined and canceled meetings.

Add `"download":true` to either body for a CSV string and count instead of the usual results. Export includes attendee names and email addresses, regardless of the displayed columns. It uses the current matching set across all pages or once per meeting in the requested calendar period. No notes, receipt URLs, form answers, locations or invitee phone numbers are included.

- GET `saved-views?tableIdentifier=/bookings` for personal and team views. GET `saved-views/teams?tableIdentifier=/bookings` for eligible local teams. POST `saved-views` with `scope: "USER"` or `scope: "TEAM"` plus `teamId`, name and tableIdentifier. A team view automatically filters to its team, rejects unrelated hosts or links, and cannot change scope later. These are organizer-owned presets. They do not grant access to team members. Optional fields include filters, searchTerm, sorting, columnVisibility, columnSizing and pageSize. PATCH by ID with `updatedAt` or `If-Match` for concurrency, and DELETE by ID. GET or PUT `saved-views/default` with that table and null or a user or system view. The UI uses `/bookings`. Tab-specific table identifiers have separate collections.
- POST `saved-views/share-links` with tableIdentifier, filters and/or searchTerm to create a seven-day snapshot. POST `saved-views/share-links/resolve` with tableIdentifier and shareLink. Both require organizer access. The opaque reference appears after the fragment. It gives no new person access. The private database stores the filters like other workspace data. This implementation does not add a layer of encryption for filter links.
- GET `saved-views/ai-filters/availability` reports AI unavailable. POST `saved-views/ai-filters` accepts tableIdentifier and query for the local rules engine. Recognized English phrases include “cancelled bookings last week”, “pending meetings tomorrow”, “confirmed calls over 30 minutes” and “meetings with Alex”. It uses the organizer’s time zone and first day of week. Unsupported queries return 422 and no text is sent outside the installation.

## Calendar connections

These calls require the organizer. The built-in writable calendar has ID `anveio`. The local preview rejects external authentication settings.

- `GET calendars` lists sources and the current destination. `POST calendars` creates a writable source from `name`, optional `timeZone`, `scheduleId` and `selected`. Update details with `PATCH calendars/{id}`. Use `GET calendars/{integration}/check` to check local configuration and repeat coverage. `POST calendars/{integration}/disconnect` accepts `id` and refuses to remove the primary, the current destination or a source with saved entries.
- `POST calendars/ics-feed/save` takes the same settings plus `ical` (a file's text) or `snapshot` (busy intervals in UTC, counts `considered` and `ignored`, nullable `through` date). The browser sends only the normalized snapshot. Do not send feed URLs. Supply `externalId` to refresh, with `If-Match` for the previous version. Clearing existing intervals requires `allowEmpty: true`. Files are limited to 2 MiB, the JSON envelope to 3 MiB, the final intervals to 5,000. The general API limit remains 64 KiB.
- Imports handle timed and all-day events, explicit busy periods, supported daily to yearly rules, exclusions, changed instances, cancellations, additional periods and position rules such as the last weekday of a month. A nominal day (`P1D`) and 24 elapsed hours (`PT24H`) can differ. Sub-daily recurrence, custom zone definitions, leap seconds and changes to a whole range of future instances require a simpler export. Compare the preview to the original before relying on it.
- If a rule extends beyond the 400-day expansion, `through` is the last covered date, inclusive in the import zone. The date is null when expansion is complete. A selected, applicable source blocks meetings ending after that coverage, including their buffers. A private availability check returns `COVERAGE`. The guest sees no private explanation. Refreshing an import with a new export extends the range. One-off saves, public claims and host approval check current coverage. Approvals also recheck selected calendars, blocked times and days away. File imports represent the last export only. Changes at the source need a new file.
- `GET workspace/revision` returns a private opaque value derived from link, booking and proposal versions, the current day in the organizer’s zone, booking end times and remaining proposal starts. Home and Bookings check it when visible and idle so that changes can be reflected without repeatedly transferring the full workspace. Refresh the relevant workspace view after a revision change.
- `GET calendars/agenda?dateFrom=2027-01-01&dateTo=2027-01-31&timeZone=UTC` overlays busy periods, selected file snapshots, out-of-office days, local events, active temporary holds, reserved options and buffers on the owner's bookings. The range is inclusive and limited to 42 dates and 5,000 blocks. A separate coverage list identifies imports with an expired recurrence window. This projection omits imported subjects, private notes, responses and hold and receipt secrets. Block identifiers are local to the response. Retrieve actual bookings separately.
- `GET calendars/busy-times?dateFrom=2027-01-01&dateTo=2027-01-31&timeZone=UTC` returns busy intervals for selected sources. Calendar dates are inclusive. Exact ending timestamps are exclusive. Repeat `calendar` for explicit IDs. `POST selected-calendars` with `integration` and `externalId` adds a source to conflict checks. Use `DELETE` with the same query parameters to exclude it. Confirmed and pending bookings always block conflicts. `PUT destination-calendars` selects the writable destination for future bookings only.
- `GET calendars/{id}/events` lists writable entries and assigned bookings. `POST` creates a local entry with title, ISO start and end, optional description, location and status. `GET calendars/{id}/event/{uid}` reads one. `PATCH calendars/{id}/events/{uid}` accepts nested `start.time` and `end.time` for changes. Booking edits use scheduling checks. `GET calendars/{id}/export` returns an iCalendar bundle for active entries and bookings. No email or provider event write occurs.

### Optional Google conflict checks

The local preview rejects this integration. Shared-store code recognizes two optional **absolute file paths**, only as a pair. `ANVEIO_CALENDAR_GOOGLE_IDS_FILE` refers to one existing Google calendar ID per line, read at startup. `ANVEIO_CALENDAR_GOOGLE_ACCESS_TOKEN_FILE` refers to an existing, separately rotated access token with free/busy permission, read for each provider request. No credentials, grants, files, network policies or deployments are supplied. Do not put tokens or private calendar IDs in the repository. Anveio does not obtain or refresh tokens.

When configured, `GET calendars` includes `externalConflictCheck: "google"`. `GET calendars/google/check` checks the current time window and reports connection status. `GET calendars/busy-times` includes merged ranges from the configured calendars with the source label `google`. Select only those intervals with `calendar=google`. These calls are private to the owner and return no provider identities. The calendars selected for conflict checks cannot be used as destinations for private copies by ID.

The adapter sends [FreeBusy queries](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) to a fixed endpoint with configured IDs and 28-day UTC windows. It sends no guest data. Browsing can reuse up to 15 seconds of results per process. Actions that check availability before writing re-read the required windows. The application releases the database lock during network I/O, then re-evaluates against a new local snapshot. It rejects malformed, incomplete and failed checks with 503. Intervals are kept out of the database. A request can span at most 64 distinct windows. A write using a check older than 15 seconds also fails closed.

This is a read-only check. A change in Google between that check and a local commit can still cause a conflict. A confirmed booking or an option held here does not block an independent Google invitation. The UI’s destinations, reminders and exports remain local. All provider tests use simulated responses.

### Optional private calendar copies

This Anveio extension is off by default and unavailable on loopback. It is independent of free/busy checks. It would require an already authorized secondary Google calendar identified by a single `@group.calendar.google.com` address in `ANVEIO_CALENDAR_GOOGLE_COPY_ID_FILE` and a separate, pre-existing bearer in `ANVEIO_CALENDAR_GOOGLE_COPY_TOKEN_FILE`. Both settings are absolute file paths. No account, token or permission was created. No external call was made in testing. The file reader does not refresh grants. The destination must be separate from calendars checked for conflicts. The code compares configured IDs without resolving aliases. Verify the destination and its existing sharing settings independently before considering use. Marking an event private does not hide it from everyone with access to that calendar.

With the integration configured, `GET calendars` includes `privateCopies: "google"`. The organizer’s **Calendars** page shows pending actions under **Private calendar copies**. No booking, move, approval, calendar preview or cancellation automatically contacts this writer. The Google, Outlook and Office 365 compose buttons are independent and can create duplicates if used in addition to this option.

- `GET calendars/google/copies` is organizer-only. It returns `enabled` and `items` with local booking `uid`, `title`, confirmed `current` interval, last acknowledged `saved` interval, `status` and opaque `revision`. Intervals can be null. This is the local record, including outstanding changes for once-confirmed meetings. It lists personal meetings currently in progress or upcoming. Shared seats, team and sequence bookings are excluded.
- `POST calendars/google/copies/{uid}` requires organizer access, `If-Match` equal to the displayed revision and a single JSON field `action` matching an available action. Choose `add`, `move` or `remove` only after reviewing the times. The client cannot name a destination, supply a time or select a provider event. `copied`, `working` and `differentCalendar` are informational. A changed action or version returns 412. An ineligible or missing item returns 404.
- The provider request uses “Busy”, UTC dates, a random identifier and a private operation marker. No title, location, guest, receipt or booking ID is sent. It disables reminders and requests `sendUpdates=none`. Each move or removal first checks that the stored event still matches, including its revision. The provider write also uses `If-Match`. No event with guests or conferencing details can be updated or removed.
- A transaction records the intention and a 30-second lease before releasing the lock for the provider request. A separate transaction records its outcome. A lost reply, provider error or expired lease requires an explicit, read-only `check` of the existing event. A retry of an unacknowledged initial insert reuses its ID. A changed or unverifiable external event can require manual reconciliation. A 409 for a changed event enables `forget`, which detaches the record locally without changing Google. Review Google first to avoid duplicate events. A booking that changed concurrently may require another review after the request completes.

## Teams and shared limits

In this installation, a team groups local calendar hosts in a single workspace. All calls below except public profiles and meeting pages require organizer access. Host and team IDs are UUIDs. There is no user provisioning, role assignment, member invitation or authorization grant.

1. POST `hosts` with a name and scheduleId. Optional weight, priority and bookingLimitsCount set the host defaults. POST `organizations/local/teams` with a name, optional unique slug and a hostIds array. Team profiles use `/calendar/p/{teamSlug}`. Profile URLs are unique across the workspace.
2. GET the team list or one record through `teams` or `organizations/local/teams`. PATCH and DELETE accept the team's current version in If-Match. Team bookings and schedules have separate subresources. The member schedule query under `organizations/local/teams/{teamId}/users/{hostId}/schedules` returns the default host schedule.
3. POST `teams/{id}/event-types` with title, slug, lengthInMinutes and schedulingType of `collective` or `roundRobin`. Use `assignAllTeamMembers: true` or a hosts array with userId. Fixed round-robin hosts use `mandatory: true`. Every fixed host joins the selected rotating host, including after reassignment. An explicit schedule on a link takes priority over per-host schedule overrides. Link slugs currently have to be unique across the whole workspace.
4. Team event types support the existing booking fields, calendar descriptions and preview-only webhooks. Team private links under the organization prefix use the same alias rules as personal links. GET `teams/{id}/bookings` applies the ordinary booking filters to that team's records.
5. POST `teams/{id}/booking-limit-pools` with name, mode, eventTypeIds and at least one of perDay, perWeek, perMonth or perYear. A round-robin link can participate in one pool. SHARED counts the host’s assignments across links and PER_EVENT keeps them separate. PATCH with null removes an interval. DELETE removes the entire pool. Only the rotating seat consumes pool capacity.
6. GET the pool's `hosts` subresource to see personal and effective limits. Use PATCH or PUT `hosts/{hostId}` under the pool with `{"hostLimit":{"perWeek":3}}` to merge or replace individual limits. Null inherits, DELETE resets all. Every interval is bounded by the host's personal limit. The team zone and week start determine the pool periods. A separate host cap applies across that host's assignments.
7. POST `teams/{id}/users/{hostId}/ooo` with ISO start and end instants. Use GET for the list, PATCH or DELETE with the record ID to change or remove it. An absence blocks the specific host across teams. A schedule shared by another host remains open for that person. Time off never cancels existing meetings.

See the team and pool examples in [the isolated handler tests](../../src/anveio/web/scripts/calendar-teams.cases.mjs).

## Back-to-back meetings

Go to **Teams → Sequences**. A sequence belongs to one team and has two to five ordered collective or round-robin links. A fixed host cannot appear twice. Every step keeps the parent link's rules, including confirmation, time limits, and conflicts. A new time requires all the meetings to fit. The planner tries other eligible rotating hosts if using the first host would block a later meeting.

- Use GET or POST `organizations/local/teams/{teamId}/event-type-sequences`. Supply `title`, `slug`, optional `description` and ordered `segments` with `eventTypeId` in each. The list accepts `take` and `cursor`. Append the returned UID for GET, PATCH and DELETE. Invalid sequences retain a reason for each affected step in the editor.
- Guests open `/calendar/p/{teamSlug}/{sequenceSlug}` or GET `event-type-sequences/{uid}` for the public summary and combined fields. One answer can satisfy the same question on several links. A conflict between question definitions makes the sequence unavailable.
- GET `event-type-sequences/{uid}/slots` with UTC start and end, timeZone, and optional format of time, days or range. Use a short range for dense calendars or large host pools. POST to the sibling `bookings` with start, attendee, optional guests, notes and bookingFieldsResponses. Pass the public revision as If-Match and use a fresh Idempotency-Key for each independent submission. A successful retry within 24 hours returns the group. Booking and workflow records commit together or roll back together.
- The private management link is `/calendar/sequence#<receiptId>`. Send that receipt in X-Anveio-Sequence for GET `sequence-booking`, POST `sequence-booking/reschedule` or POST `sequence-booking/cancel`. Use the group's current revision as If-Match. The slot query accepts `sequenceBookingUidToReschedule` with the same private header. Individual receipt IDs work independently. Moving or cancelling a step can make a group move ineligible. Removing the sequence stops future bookings but preserves appointments and their receipts.

See [the sequence tests](../../src/anveio/web/scripts/calendar-sequences.cases.mjs) for payloads and conflict cases.
## Shared meetings and seats

In the link editor enable **Seats** and set one to 1,000 attendees per time. Seats switch off extra guests. A seat link cannot repeat. Approval is optional. Only one meeting counts toward a host's meeting and duration limits, regardless of seats. A pending seat takes capacity. A hold takes capacity until it expires, so a later claim can still fail.

- Event type input `seats` accepts `seatsPerTimeSlot`, `showAvailabilityCount` and `showAttendeeInfo`. A null value disables seats when no future seat bookings would be affected. Available ranges expose either `seatsRemaining` or a coarse filling notice as applicable. Fully occupied slots are excluded from the time picker.
- Each claim has a distinct booking UID, private receipt, `seatUid` and a shared `sessionUid`. This keeps existing individual management routes stable. A guest uses the same private receipt header as for an individual booking. Other confirmed guests' display names appear only if sharing is enabled and those people booked with sharing on. Guest email addresses, answers, seat IDs and private links never appear on another guest's receipt.
- An organizer can GET `bookings/{sessionUid}` for active attendees and occupiedSeats, or GET `bookings/by-seat/{seatUid}` for a seat. A seat retains its reference if moved into another session. The lookup for a closed seat lists only that attendee. The organizer can also use `bookings/{sessionUid}/attendees` or append a live seat UID.
- For an approval link, POST `bookings/{sessionUid}/seats/confirm` or `/seats/decline` with `seatUids` (1–500) and an optional decline reason. Repeating a decision returns only newly changed IDs. A confirmed seat can be declined. The UI includes a `versions` map keyed by seat UID to reject stale selections. A batch must pass validation in full before any decisions apply. The ordinary booking confirm/decline operations reject seats.
- To change one attendee, POST `bookings/{sessionUid}/cancel` with seatUid and optional cancellationReason or POST `bookings/{sessionUid}/reschedule` with seatUid and start. Editing the shared location on an active booking updates all active seats. These administrative endpoints require organizer access, including by-seat lookup.

See [the seat cases](../../src/anveio/web/scripts/calendar-seats.cases.mjs) for examples and visibility checks.
## Anveio Discover

The local directory lives at `/calendar/discover`. It starts empty. Organizers opt in from **Links → List on Discover**. Only reusable, active, non-hidden links appear. Pausing or hiding removes a link from search. Re-enabling it restores an existing listing. Removing the listing permanently detaches the link from Discover without cancelling bookings.

- Organizer POST `discover/services` requires eventTypeId, category and a city for in-person services. Optional fields include headline, description, subcategory, neighborhood, postalCode, online, priceInCents (USD) and newClientDiscountPercent. One listing per link. GET the collection or a record. PATCH and DELETE accept If-Match. These publishing controls are Anveio extensions.
- Public GET `discover/catalog` lists local categories and cities. GET `discover/listings/search` supports area (city or postal code), neighborhood, onlineOnly, category, subcategory, query, localQuery, maximumPrice in dollars, maximumDurationMinutes, availableWithin (today, tomorrow or this_week), timeZone and Anveio's partOfDay, discount, sort and page. A page contains up to 24 records. When a neighborhood or query yields no matches, the response identifies a wider region or fallback category. Search does not infer a home area. The local week ends on Sunday. Search defaults to UTC unless the guest supplies a zone.
- GET `discover/listings?ids=…` takes one to fifty distinct listing UUIDs, comma-separated or repeated. With includeNextAvailable=true, up to ten published listings receive slot checks for the current and following six local dates. GET `discover/listings/provider?listingId=…` returns the other services for that same profile alongside the chosen one. The shared scheduler determines openings. Search never reserves a time.
- Public links from the directory include a listing parameter. GET `public/{username}/{slug}?listing={listingId}` returns a discovery object. Pass only listingId and version in discovery to POST `bookings`. The service must still be listed on the same link and carry the reviewed version. The receipt keeps a snapshot of the price and advertised offer. No payment is collected. New-client eligibility and fee calculations are outside this implementation.
- Guest favorites use the current browser’s local storage, capped at fifty. Independently, organizers can GET `discover/favorites` or PUT/DELETE a specific favorite by listing ID. GET or POST `discover/service-requests` or DELETE by ID. The service, category, optional subcategory and searchedArea form a saved local request with a 90-day lifetime. The response reports local matches. No external catalog, web search, geocoder, call, job, email or listing fee is triggered.

See [the directory tests](../../src/anveio/web/scripts/calendar-discover.cases.mjs) for examples.

## Booking management

The organizer uses `bookings/{bookingUid}` with the current version as If-Match. UID and receipt are separate. The private receipt never belongs in queries, contact exports or the calendar reference.

- POST `request-reschedule` with an optional `rescheduleReason` of up to 500 characters. The time is immediately cancelled, pending reminders are invalidated and the slot can be used by another booking. Only the organizer can ask. The organizer sees a message with the private receipt to copy. No notification is sent. A meeting with rescheduling disabled cannot use this action.
- For a personal one-off, add `options` with one to three new ISO times. This Anveio extension replaces the previous alternatives, even if there was only one time in the original invite. Whole minutes only, with an explicit offset. Exclude the current start. Every supplied choice must be distinct and available at commit. Omit `options` to reuse the remaining available alternatives. A failed check leaves the booking intact. Send `If-Match` with the booking version. The organizer sees `replacementOptions`. Guests see the currently available subset through their receipt. With `holdOptions`, other links cannot use these times or their buffers while the request is open. Each hold ends at the notice cutoff, or earlier if the request closes.
- Up to 30 days after the request, the original private receipt can select a different time via GET `guest/options`, GET `slots` and POST `guest/reschedule`. This works even after the original time passes. The public single-use link stays spent. The new time must be available within the most recent selection. For a one-off, the request ends sooner if its last option reaches the notice cutoff. Limits and approval still apply. The organizer or attendee can close the request using the corresponding `cancel` action, which leaves the booking cancelled. A direct reschedule without a request is an atomic change that keeps the original time on failure.
- POST `guests` accepts `guests` as email strings or objects with email and optional name, timeZone, language and phoneNumber. Select saved contacts with `contactIds` or `contactTagIds`. Entries are combined once per email. The entire request fails if a contact lacks email, a reference is unknown or there would be more than ten additions or thirty guests total. Five successful additions per booking per minute are allowed. Seated meetings require individual bookings. A guest with the primary receipt can see addresses, while contact notes and guest profiles stay private. No email or SMS is sent.
- GET `references` also works at `organizations/local/teams/{teamId}/bookings/{bookingUid}/references` for bookings belonging to that team. It returns the Anveio calendar file UID, local destination and booking UUID. This is a local reference with a string ID. There are no external provider references.
- GET `bookings` also accepts `bookingUid`, comma-separated `eventTypeIds`, `teamId`, `teamsIds`, `afterCreatedAt`, `beforeCreatedAt`, `afterUpdatedAt`, `beforeUpdatedAt` and asc/desc sort controls `sortStart`, `sortEnd`, `sortCreated` and `sortUpdatedAt` in that priority order. Date boundaries are inclusive. A list without status or sort orders by descending local UUID. UI dates use the organizer's time zone, lists open with ten rows and saved view identifiers retain Pending and Cancelled for the Unconfirmed and Canceled tabs.

### Rescheduling a flexible meeting

In `guest/reschedule` or `bookings/{uid}/reschedule`, pass a new `start` and optionally `lengthInMinutes`. Use an offered length from `guest/options` or the reusable link. Request matching slots with `duration`. Omitting the length retains the original, subject to current availability. A removed length returns 422. The UI shows changes before confirmation. One-off choices, restricted time selections, shared seats, sequence segments and directory services stay at their agreed length.

The selected interval is rechecked against the schedule, limits, other meetings and buffers before saving. A failed change preserves the original booking. Both readers see the updated end, length and version on success. This moves one occurrence. It does not resize a series or allow a duration-only edit at the same start.

### Editing one meeting from two devices

The organizer’s booking dialog keeps the version from when a cancellation, decline, guest addition or change request was started. A refreshed booking blocks an unfinished decision until the organizer reviews it. A stale write returns 412. Private notes follow a refresh while untouched. If another device saves a different note during an edit, the dialog shows both versions. Choose **Use saved note** to discard the local edit or **Keep my edit** and then **Save note** to replace the latest version. Closing the dialog discards unsaved text.

### Guest messages

For a personal meeting, **Guest update** uses the existing organizer GET `bookings/{bookingUid}` and checks its version on open, when returning to the page and every 15 seconds while visible. A detected change or a failed check blocks the draft. The user can copy the message body or download a recipient-free `.eml` on this device. Optional personal text is held in the open dialog. There is no sending API. A downloaded or copied message is a snapshot and cannot be revoked by the app.

The draft starts with the guest’s name, meeting title, time in the guest’s zone, status and organizer name. Private calendar titles are masked. It omits contact fields, question responses, other participants, reasons and private notes. The confirmed meeting location and private link are separate opt-ins. Pending requests can include the private link but no location or attachment. A confirmed or cancelled appointment can include a private calendar file with the booking UID and version as `SEQUENCE`, without attendees, scheduling instructions, a booking link or the personal message. A pending change request has a separate review screen.

## Insights and attendance

Open `GET workspace?view=insights` for the filter options. For a single organizer with more than 50 links, the menu loads all reusable titles and the 25 most recent one-offs. Search older invitations with `POST workspace/links`.

Use `POST workspace/insights` for a private report. Send `startDate`, `endDate` (inclusive, 1–366 days), `timeZone` and `dimension` (`createdAt`, `updatedAt` or `startTime`). Optionally narrow the report with `eventTypeId`. Personal scope defaults to `user` and accepts only `owner` as a host filter. The additional local views support `org` and `team` scope with an optional `hostId`. Supply `selectedTeamId` only for a team report, where it is required.

The default result includes key figures, daily series, summary titles, average duration and top hosts. It omits individual guest records. Add `detail: {metric, page}` to fetch matching meetings with UID, title, start, end and primary guest name. Metrics are `created`, `scheduled`, `pending`, `completed`, `rescheduled`, `cancelled`, `rejected`, `no_show`, `no_show_guest` and `minutes`. Pages start at 1, return 25 meetings sorted by start time and clamp to the last page. Later reads reflect new bookings and edits.

Use POST `bookings/{bookingUid}/mark-absent` on an accepted booking after it starts. Include `host` (boolean for the entire host side), `attendees` (array of email and absent boolean), or both. The earlier single `absent` input still works for the main attendee. Unknown emails and duplicates fail the entire operation. Unspecified people retain their status. On a group meeting, host attendance applies across accepted seats. Extra attendance information is organizer-only.

- POST `insights/bookings/kpi-stats`, `members`, `event-trends` or `average-duration` with `scope` of user (personal), team (include selectedTeamId) or org (the local workspace), timeZone and optional columnFilters. Date filter example below. The first date filter selects the date dimension and reporting period. Additional filters apply to both periods. Supported type codes are dr, t, n, ms and ss with the values used by saved views. An empty request or just timeZone preserves the original local summary response.
- Anveio defaults to creation date over 30 days through today. Select up to 366 days. The previous period is the same number of local dates immediately before this period. A zero baseline returns a null percentage change. Every booking in the chosen cohort counts once, including each seat. Scheduled counts accepted bookings. Completed requires an ended, accepted booking without host or main attendee absence. Guest no-show counts affected bookings, including additional guests. Rescheduled counts bookings with at least one completed move. Attendance, cancellations and reschedules are attributed to the selected date dimension. Durations are accepted meeting minutes. Host rankings use local IDs and names. No email hashes, satisfaction scores or star ratings are fabricated.
- POST `insights/booking-limits/usage` with scope, optional date, offset, limit up to 100, optional userUuids and eventTypeId. Team requires selectedTeamId. Org requires eventTypeId. The personal ID is owner. A local date is interpreted separately in each limit's zone. Without a date each zone uses its own today. Intervals are inclusive. Remaining never goes below zero. The binding limit compares user and link counts. Team, pool and duration usage are separate extensions. Pending bookings count toward capacity here, with their contribution itemized. A meeting with multiple seats counts once. A single approval moves that meeting out of pending. Held but unbooked times are excluded. Global host counts follow the host's own schedule zone and the workspace week start, independent of a link's schedule override.

```json
{"scope":"org","timeZone":"America/Los_Angeles","columnFilters":[{"id":"startTime","value":{"type":"dr","data":{"startDate":"2027-01-01","endDate":"2027-01-31","preset":"custom"}}}]}
```

## Calendar copies, titles and private notes

The organizer’s **Add to my calendar** menu builds time-only compose URLs locally. The booking detail view also allows the displayed meeting title and location if details are enabled for the host. This optional, limited projection has no recipient fields, booking ID or calendar description. It is distinct from `GET bookings/{uid}/calendar-links`, which can contain the configured host title and description. Opening a compose URL shares its contents with the selected service and may leave them in browser history. The host confirms the new event in that service. No external save or later update was tested.

GET or PATCH `organizations/local/calendar-invites` uses the same two audiences as link descriptions. Workspace modes are `inherit` for standard text and `custom` for a template. Use the returned version in `If-Match` when saving. Link `standard` bypasses inheritance. Templates accept up to 5,000 characters of plain text with variables. HTML tags are removed. Calendar links and files intentionally omit private management URLs. Anveio has no configured organizer email to expose.

The link editor supports these event type settings.

- `customName` accepts a title with placeholders like `{Link title}`, `{Organiser first name}`, `{Scheduler}`, `{Event duration}` and `{Location}`. The guest sees the resolved `calendarTitle`. An unconfirmed booking does not interpolate a location in this template. Answer slugs can be used in titles and descriptions.
- `defaultGuests` lists up to ten unique addresses. Clear with an empty list or null. Additional guests are deduplicated against them. These host-added addresses are excluded from guest receipts, guest variables and public listings. Seat bookings ignore defaults.
- `hideCalendarNotes` and Anveio's `hideCalendarAnswers` omit guest notes and responses from calendar descriptions and title variables. Explicit private note templates can still use them. `hideCalendarEventDetails` reduces the host calendar file to a private Busy event and excludes the private reminder from the file. The organizer retains details inside Anveio.
- `privateNoteEnabled` with `privateNoteTemplate` adds a host-only note to organizer downloads. In `privateNoteMode: duplicate_event` a second private, transparent event follows changes to the meeting. In `separate_events` the note is in the host file's description. Personal scratch notes on the booking are never exported. External compose URLs omit private reminders.
- `destinationCalendar` takes `{"integration":"anveio","externalId":"…"}` with a writable local calendar ID, `anveio` for the primary calendar or `none` to omit host calendar assignment. Null inherits the host default. Existing assignments remain stable. A booking without a destination still counts for availability and still has a guest file.
- Title, privacy settings and default guests are captured at booking time. Description templates resolve at download, in the recipient's zone. Host and guest files can differ. Keep exported host calendars private.

## Change policies

The link editor uses **Reschedule & cancel**. The [v2 update settings](https://cal.com/docs/api-reference/v2/event-types/update-an-event-type) are accepted as `disableCancelling: {disabled}` and `disableRescheduling: {disabled, minutesBefore?}`. Local reads use booleans and the separate `reschedulingCutoff` in minutes. A zero cutoff has no additional restriction. Changes exactly at the minute boundary are accepted. These restrictions concern guest actions. Hosts can always cancel an upcoming meeting.

- `cancellationReasonPolicy` is an Anveio field. Choose `none`, `host`, `attendee` or `both`. A required reason must contain non-whitespace text. The check also applies when cancelling future occurrences or a sequence.
- `allowReschedulingPastBookings` permits moving an existing active booking after its original start. The cutoff concerns future meetings. The usual constraints and approval apply to the new time. A move retains booking identity and history, and resets past attendance flags.
- `allowReschedulingCancelledBookings` can supply a new `bookAgain` path in a cancelled receipt. This creates an independent booking. One-offs, revoked or exhausted aliases, outstanding reschedule requests, routed bookings and sequences do not yield a public fallback. A separate request from the organizer to reschedule retains its own 30-day workflow.

## Optimized starts

On reusable event types set `showOptimizedSlots: true` or choose **Availability → Optimize start times**. Anveio subtracts conflicts and buffers from the hosts' working intervals, combines the remaining required-host hours, then fits the selected duration and start interval. It prefers round starts when they preserve the number of choices and checks each candidate again before listing or booking. An unchanged, unexpired guest hold stays valid across a shift of the grid if the held meeting is still free. This does not change the explicit starts of one-off invitations. See [the example and evidence](research.md).

## Guest time proposals

A reusable event type can have a `bookingProposalCount` of 1–5. Use `null` for ordinary booking. Anveio's picker requires exactly that many different choices. A private link limited to fewer starts reduces that count. The API accepts one through the configured maximum, following the [published update schema](https://cal.com/docs/api-reference/v2/openapi.json). Five is a local cap. Seats, recurring meetings, sequences and one-off invites cannot use this mode. Payment handling is absent.

- POST `proposals` accepts the booking selector, guest details, answers, notes, duration and other ordinary booking data with `starts` as a list of UTC instants in place of `start`. Omit reservation and recurrence fields. Supports `If-Match` against the link and a 24-hour `Idempotency-Key`. An unconfirmed public request does not occupy the host calendar or trigger booking workflows. Each attendee can have one pending proposal per link.
- Open `/calendar/proposal#{receiptId}` privately, or pass the receipt in `X-Anveio-Proposal` for GET `proposal` or POST `proposal/withdraw`. The guest sees a status and proposed times, then the private booking link or any decline reason. No message is sent.
- Organizer GET `proposals` supports pagination and `status=open` for pending items with at least one available choice. GET `proposals/{id}` also returns the answers. POST `proposals/{id}/confirm` with `{"start":"…"}` to accept exactly one, or POST `proposals/{id}/reject` with an optional `reason`. Actions check `If-Match` against the proposal. Changed link versions, used aliases, occupied slots and expired routing references are checked again in the same transaction as confirmation. The ordinary booking and reservation endpoints reject attempts to bypass host review.

The proposal routes are Anveio extensions. This is the opposite direction from the one-off host invitation, which reserves all offered times by default.

## Custom questions and prefill

The booking, registration and routing editors share field definitions. A custom booking field accepts `field: "custom"`, a stable `slug` of letters, digits, hyphens and underscores (case-sensitive), `label`, `type`, optional `required`, `hidden`, `placeholder` and `disableOnPrefill`. Use at most 24 custom questions, 40 options per choice field and 2,000 characters per string answer. Legacy `text`, `textarea` and `radio` map to short text, long text and radio group.

| Types | Answer in `bookingFieldsResponses[slug]` |
| --- | --- |
| `shortText`, `longText`, `address`, `phone`, `url`, `email` | String. Long text accepts `minLength` and `maxLength`. Phone and HTTP(S) URL syntax are checked. Email can restrict domains or addresses using `requireEmails` and `excludeEmails`. |
| `number`, `checkbox` | Finite number or boolean respectively. A required checkbox needs true. |
| `select`, `radioGroup` | One string from `options`. |
| `multiSelect`, `checkboxGroup`, `multiEmail` | Distinct strings in an array. The first two use `options`. The third takes email addresses. |

Use `showWhen: {"fieldSlug":"Project","anyOf":["Website","App"]}` on a later question for conditional display. The earlier field must be a choice or checkbox, whose values are `"true"` and `"false"`. Legacy `when: {"field":"Project","equals":"App"}` is accepted. Changing an answer clears questions that no longer apply. The API rejects answers outside the visible set and strips hidden definitions and email rules from public pages.

Booking links accept `name`, `email`, `notes`, repeated `guests` and query parameters matching identifiers, such as `?Project=Website&Project=App`. Repeat the same key for list answers. `cal.tz` is an alias for `timeZone`. Links are visible to browsers, servers and anyone they are shared with. Avoid sensitive values. The embedded component can also supply name and email through its origin-checked message channel. A disabled prefill is a UI setting and offers no authentication or authorization.

## Default booking questions

Use `cal-api-version: 2026-06-12` on organizer event-type and `booking-fields` calls for the combined list of default and custom questions. The local unversioned resource preserves separate `bookingFields` and `systemFields` arrays. Versioning here applies to field handling only. It doesn't select a complete Cal.com wire format.

- GET includes the eight default fields. PUT replaces questions, restoring omitted defaults. POST adds custom questions only. PATCH takes changes by `slug` excluding `field` and `type`. DELETE with a trailing slug removes a custom question. Workflow-added phone fields are ignored on replacement. An empty array, stale identifier or duplicate entry is rejected in the versioned endpoint.
- Defaults use `field` and the optional identical `slug`. Names accept `variant` of `fullName` or `splitName`, optional labels, placeholders and `lastNameRequired`. Location can be relabeled. Other supported keys are `email`, `attendeePhoneNumber`, `title`, `notes`, `guests` and `rescheduleReason`. Mark at least one contact channel visible and required. Hidden answers, private rules and organizer-only definitions stay off the public form.
- To build a phone-only form, include `{"field":"email","hidden":true,"required":false}` and `{"field":"attendeePhoneNumber","hidden":false,"required":true}` in the same request. Submit a full `attendee.name`, `attendee.timeZone` and `attendee.phoneNumber` with a + country code. Missing email is represented by an empty string in the local booking. The phone field accepts a leading plus and 6 to 15 digits with spaces, parentheses, dots or dashes. No verification or message transport is connected.
- A guest-supplied `title` becomes the booking topic and leaves the booking link title intact. `{title}` in a calendar template refers to that topic. A required change reason uses `reschedulingReason` on the guest move. Sequence booking collects the union of visible questions, enforcing the rules of each link separately and forwarding fields only to segments that ask for them.

## Door check-in

A confirmed RSVP receipt has a `registration.checkInToken` distinct from the private receipt ID. The image encodes `anveio:check-in:1:` plus the token. Keep it private. The organizer can read a scanner's text or an image locally. The image stays in the browser. The client removes the prefix and POSTs `{checkInToken, sessionId?}` to `events/{uuid}/check-ins`. Successful calls return `kind` (`checked_in`, `already_checked_in` or `not_confirmed`), limited registration details, timestamp and status. Unknown codes and session mismatches return 404. Repeat scans preserve the first timestamp. Manual POST and DELETE on `events/{uuid}/registrations/{id}/check-in` check in and undo. A checked-in attendee cannot cancel their own place. No on-device camera permission, account change or email is involved.

## Team events and additional presenters

- GET or POST `teams/{teamId}/events` lists or creates events within one local team. Personal event creation uses `events`. All local events include the owner first. Team events accept `hosts: [{userId}]` with local IDs from GET `events/{uuid}/host-candidates?search=...`. Only names and IDs exist for these presenters. Use PATCH on the event to replace its hosts. Team membership is required throughout the event. Publishing or changing the roster checks active sessions against bookings, holds, absences and calendars. The team’s public profile links to its own upcoming public events.
- List events by `slug` or `status=draft|upcoming|past`. Start-time ordering and cursor scope follow the documented lifecycle filter, including future cancellations under upcoming. The organizer’s grouped UI puts all cancellations under past and cancelled. Use `limit` and `cursor` or send the API version header for pagination on the unscoped collection.
- GET and POST `events/{uuid}/co-hosts` list and save private email **drafts**. Repeating `{email}` refreshes the row without changing its position. PATCH `.../co-hosts/order` requires `{coHostIds}` naming every current draft once. DELETE `.../co-hosts/{id}` removes one. Drafts never create invitations, access links, public presenters or rights. Use `If-Match` with the event version for concurrent changes.

## Event guest updates

All writes in this section create **local drafts and previews**. No provider, verified sender, invitation token, network job or delivery claim is involved.

- POST `events/{uuid}/invitations` with any of `emails`, `contactIds`, `contactTagIds` and `pastEventUuids` plus optional `hostNote`. A maximum of 200 unique recipients applies. GET lists drafts. DELETE with the draft ID removes one. Use `?preview=true` on POST to check outcomes without saving. `invitedCount` is always zero. `draftCount` counts new drafts. An already invited outcome means an existing draft. Phone-only contacts appear in `contactOutcomes`.
- POST `events/{uuid}/invitations/phone` accepts a saved `contactId` and optional `channel` of LINK, SMS or WHATSAPP. The response contains a reusable public event URL with no personal data and a stable draft ID. Sharing remains manual.
- Local guest registration accepts email or an international `phoneNumber`. A confirmed attendee can POST `{rsvpResponse}` to `rsvp/response` using the registration receipt header. YES and MAYBE hold the place. NO cancels and releases it. An attendee already checked in cannot change their response.
- POST `events/{uuid}/messages` with plain text `subject`, `body` and `segment` of GOING, MAYBE or PENDING. Narrow by `sessionId`, `locationId`, `checkedIn` or `contactTagId`. A series requires a session to filter by attendance. Without it the series audience deduplicates across remaining sessions. Phone-only guests count as skipped. Use `?preview=true` before saving and optionally pass `X-Anveio-Recipient-Count` to reject a changed count.
- Optional `scheduledAt` must be at least five minutes ahead and before seven days after a single event or selected session ends. A series-wide preview must precede its end. GET lists previews. The first access after a deadline evaluates the current audience and the next write persists the result. POST `.../messages/{messageId}/cancel` cancels a future preview. A scheduled preview never sends a message.

## Event presentation

- POST `events/{uuid}/cover-image` as `multipart/form-data` with one `file` (PNG, JPEG or WebP up to 10 MiB). Cover edits take effect immediately. The response has `coverImageUrl`, `coverImageWidth` and `coverImageHeight`. DELETE on the same route retires the image. The original Anveio poster then appears.
- POST `events/{uuid}/person-avatar` with the same format up to 2 MiB and 2048 pixels per side. Set the returned `avatarUrl` in a PATCH on the owning event, under `lineup.people` or `schedule[].people`. GET lists the event's library. DELETE with an unused image ID cleans up an unattached photo. An event can store 100 such photos. Unattached and draft images require organizer access. Published images have same-origin URLs and are served only while referenced by a published event.
- The server caps inputs at 16 megapixels and 8192 pixels per side, normalizes static images to WebP and scales large covers to 1920 pixels and speaker photos to 512 pixels on their longest edge. Image bytes have a separate SQLite or PostgreSQL table and share the event's write transaction.
- PATCH also accepts `liveStreams` with up to five HTTPS links, `theme` of light, dark or null, and `background` with an effect and three hex colors. Lineups support up to 30 people. A person can have a name, role, local photo, five profile links and six media items. Stream and profile links open only on a visitor's request.

## Page privacy

The built app applies `private, no-store`, `Referrer-Policy: no-referrer`, `nosniff` and `noindex` to the entire calendar route, including a closed link or a page with storage disabled. Browser reads omit the referrer. Writes use `strict-origin` to keep a checkable origin without sending the path or query. See [Referrer-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy) and [HTTP caching](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2.2.5). These headers do not erase browser history, copied URLs or server access logs. Use the direct URL without personal prefill parameters whenever possible.

A local Chromium trace showed the query string on early same-site stylesheet requests before adding the HTTP policy to the generic page. The browser regression [checks the actual request headers](../../src/anveio/web/scripts/calendar-privacy.flow.mjs) from a fresh page through confirmation and receipt reload.

## Read a booking link without JavaScript

Append `/llms.txt` to a profile or `.md` to a booking link. For example, `GET /calendar/p/anveio/llms.txt` lists the profile's visible links and `GET /calendar/i/{id}.md` describes a particular private invitation. These are normal calendar paths outside `/api/v2`. Documents include the exact slots request, any booking fields and an example body for the appropriate endpoint. Use the visitor's answers and an available UTC start. A successful proposal or booking awaiting approval is still pending. No messages are delivered.

HTML advertises alternate representations and includes a no-script summary. Documents omit private answers, query string prefills, masked locations and hidden questions. Private URLs remain sensitive. These responses are marked noindex and no-store. Unknown URLs return a plain 404 and closed or consumed offers return 410. The public profile never indexes one-offs or private aliases.
