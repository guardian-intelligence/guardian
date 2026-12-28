# Anveio Calendar

[Open Anveio Calendar](https://anveio.com/calendar) to offer one, two or three times for a single meeting. One organizer manages the calendar. Guests use the private link without an account. The [Guardian implementation](../../src/anveio/web) runs independently of Cal.com.

[Latest verification](verification.md) · [What was observed on Cal.com](research.md) · [Searchable report](#searchable-offline-report) · [Product ledger](#product-ledger) · [HTTP guide](api.md)

## Offer times

1. Sign in at [anveio.com/calendar](https://anveio.com/calendar) using the Calendar organizer access token. Keep that token private. Guests only need their invitation link.
2. In **One-off invite**, check the organizer name, meeting title, duration and time zone. Pick up to three future starts. Add the location or meeting URL if needed. **Save draft** keeps a private draft without holding times.
3. Choose **Create link** and **Copy link**. Share that link yourself. By default, Anveio holds the proposed times against other Anveio bookings. It does not block an outside calendar.
4. The guest selects a time, enters their details and chooses **Confirm**. A successful booking closes the original link and frees the other choices. The guest should keep their private receipt and can download a calendar file.
5. Check **Bookings** for the result. See [scheduling and access](deployment.md) for the operating limits and the [live API description](https://anveio.com/calendar/api/v2/openapi.json) for integration.

Anveio does not send invitations or confirmation emails. A calendar file import is a snapshot. Check any outside calendar before offering times.

## Run a prebuilt preview

If you have the packaged preview, keep the folder together. On macOS open **Open Calendar.command**. Alternatively, from the package folder run `node preview.mjs --portable` and open the printed address. The launcher uses an installed Node runtime. The test build uses Node 26.15.1. Keep the terminal open. **Control-C** stops the server.

The packaged preview only listens on `127.0.0.1`. The server receives no database, calendar provider or mail credentials from your shell. Try a second browser window on the same computer as the guest. Links work only on that computer while the preview runs. Any local user or process able to reach the preview could act as the organizer. Use synthetic details on a trusted computer. After the first run, the package's private `data/preview.sqlite` and SQLite sidecars hold the workspace. Keep them private and separate from source control. To check a new build, create a new package folder.

To prepare or test a package from a trusted local build, run these commands from the worktree root after `vp run @guardian/anveio-web#build`. The last argument on either command can optionally specify the `app` directory extracted from a trusted Bazel output archive.

```sh
node src/anveio/web/scripts/calendar-package.mjs .guardian/calendar-preview
node src/anveio/web/scripts/calendar-package-check.mjs
```

The [packaging check](../../src/anveio/web/scripts/calendar-package-check.mjs) creates a synthetic three-time link on loopback and accepts one option in a separate browser context. On Unix it force-quits the launcher and checks that the server releases its port. It restarts the preview, verifies the private receipt, counts exactly one booking and checks that the public link is closed. It also exercises port conflicts, development build cleanup and normal shutdown. It does not open a system browser. It checks that a [fresh installation can recover the booking](#restoring-a-synthetic-backup) from an online snapshot.

## Try it with synthetic data

From the **worktree root**, use the repository's Vite+ and Node toolchain.

```sh
CI=true vp install
vp run @guardian/anveio-web#calendar
```

Open [the local organizer](http://127.0.0.1:4268/calendar). Pick a date and one, two or three times. Adjust the title, duration, time zone, host name and optional details. Create the link, then open it in a private window on the same machine. Pick a time, enter e.g. `alex@example.test` and confirm. Save the private receipt to move or cancel the meeting. The original link closes. The organizer’s status card updates automatically. Reopen it via **Links** → **View status**, or open **Bookings**. No email goes out. A local URL only works on this computer.

To display a booking code, choose the QR button next to **Copy link**. Keep it private just like the link. In the preview, scanning it from another device will not open this computer’s calendar.

When none of the listed times works, the guest can choose **Suggest other times**. They can share one to three times and a time zone without entering their name or email. Open **Booking activity → Review times** or use **Review suggestions** on the link's status page. Check your local time, the guest's time and any conflicts. Choose times and decide whether to keep earlier options. **Use selected times** changes your draft. Review any deadlines, then **Save changes** to update the same link. The guest can use that link to book. No automatic reply goes out.

Suggestions are visible only to the organizer. Someone else with the same link can also suggest times, so check the context before changing plans. A suggestion makes no reservation, and the original offer stays open until you change it or someone books. Suggestions disappear after an edit, booking, expiry or 30 days. See [different times](api.md#different-times-for-a-one-off) for limits and retry details.

**Save draft** keeps one private invitation for up to 30 days from your last changed save. No time is held. Use **Resume draft** on the same workspace to review and reopen it. **Update draft** saves your changes. **Saved draft** also lets you discard it. If another tab publishes, deletes or replaces the copy, review the latest state first. **Create link** rechecks every choice and clears the saved copy only after success. A separate new link leaves it alone. No automatic draft save runs when you navigate away.

For a formatted agenda, open **More options → Format** beside Description. Use headings, lists, bold, italics or a link. **Apply** updates the current draft. **Remove formatting** returns to plain text and keeps link addresses. The same editor is available in **Basics** on a reusable link. Calendar files use the plain version.

For a single place, enter a location and select **Hide location until confirmed** if it is private. Plain text is public by default. Use **Options** beside Location to offer up to six ways to meet. New choices hide organizer details by default. A public label like “Video call” always hides the underlying link. A single fixed choice adds no extra step for the guest. You can also ask the guest for their phone, address or preferred place. To return to a blank location, remove all choices and select **Apply locations**.

To change where a booked meeting takes place, open its entry in **Bookings** and choose **Edit location**. Type the new details or choose one of the organizer’s places from the original link. The private guest page updates after approval. Share the change yourself and update any existing external calendar copies.

Before creating or updating a one-off, choose **Preview** beside the save button. On a phone, tap the eye icon. You can switch the display time zone, try a time, see the guest-facing location and fill in a sample answer. On larger screens **Phone** shows a narrower layout. Confirmation is disabled. Back clears sample answers. Close the preview to continue editing. The composer still checks availability and the server rechecks at save time.

When a booking is confirmed, **Add to my calendar** in the private invitation status offers Google Calendar, Outlook and Office 365 compose links. They send “Busy” and the times when opened. In **Bookings** you can optionally include the meeting title and location when the event permits details. Review the preview before opening another site. The existing **Calendar file** download can also include configured private host reminders, so keep that file private. Copies made this way do not update automatically.

The optional **Set up calendar** shortcut opens a two-step review of your name, public address, time zone and regular hours. The same screen stays available under **Settings → Calendar setup**. It shows the current conflict sources. It does not connect any provider. Changing your public address changes the URLs for your personal reusable links.

To add a public picture, open **Settings → Add photo**. Choose a JPEG, PNG or WebP image. Frame the square with the position and zoom sliders. **Use photo** stages the crop on this device. The entire square becomes public after **Save changes**. It appears in a circle on your public profile and on personal links using your profile name. Changing the organizer name on a link hides that picture there. Removing the photo and saving retires its URL. Previous viewers may have kept copies.

In **Settings → Appearance**, choose separate dashboard and public themes. For a custom accent, enter a six-digit hex color or use each color picker. Check the two contrast readings and the preview, then **Save changes**. New personal links use the enabled layouts and default view. Open a link’s **Appearance** tab to turn off **Use account layouts** for that link. Existing links keep their saved layouts until you turn inheritance on. One-off invitations always show the offered times.

Under **Settings → One-off invite defaults**, set a title, duration, clock format, notice, buffers and guest and approval preferences. A saved location starts hidden until confirmation. Use **Save invite defaults** inside that section. These defaults apply only when starting a new one-off from scratch.

For a side-by-side view, select **Week view**. You can also open **Bookings → Calendar view** and select **Offer times**, or click an empty half hour in the day or week. Anveio checks your defaults, including buffers. Green marks your usual hours. Outside hours remain selectable when free. Use the arrow keys to move around, and Enter or Space to add or remove a choice. Your picks stay selected as you change weeks. Choose **Use 2 times** for two choices, review the details and create the link. This leaves a separate saved draft alone unless you explicitly change it.

To get suggestions, select **Find times**. It starts from the date on screen and checks your working hours, overrides and conflicts. To compare with a colleague, enable **Match guest hours**, choose their time zone and adjust their hours. This checks the hours you enter only. Review the suggested times, clear them to see other openings, or add them alongside any times you already chose. Creating the link checks availability again.

For a similar meeting, choose **Use as template** on the previous status page or in the link's options. Check the title and questions for names or details specific to the previous meeting. Choose fresh times, add a location if needed and create the new link. The original stays as it was. The button is hidden when question rules contain individual email addresses.

With a keyboard, Tab into the calendar or time list once. Use arrows to move between available choices and Enter or Space to select. In the calendar, Home and End move within the week. Page Up and Page Down move to the nearest available day in the adjacent month. Add Shift to jump one year. If that month has no available dates, use the month buttons. In the time list, Home and End move to the first and last available times. Left and right step through the list, while up and down follow the current column. The same controls work in the availability date picker and on reusable booking pages. A guest opening a one-off gets only the offered options as individual buttons.

On a phone, tap a date to jump to times, then the date above the time buttons to return. Tap the selected count to review or remove choices. Switching time zones keeps the same instants and moves the visible date with the selection. Use the row under the title and duration to edit your organizer name and meeting location.

To prepare a message after someone picks a time, open the meeting in **Bookings → Guest update**. Review the guest’s local time and edit the optional note. Choose whether to include the confirmed location, their private booking link or a calendar file. **Copy message** copies the body. **Download draft (.eml)** includes the subject, message and any selected attachment. Neither action adds recipients or sends anything. Keep a private booking link between you and the guest.

To move a one-off meeting, open it in **Bookings** and choose **Request reschedule**. Keep or remove earlier alternatives, then add up to three times. Compare both time zones and resolve conflicts. **Release time and prepare request** cancels the current time immediately. Copy the message to the guest privately. Their original booking receipt displays the new options. The invitation you first shared stays closed. **Withdraw request** releases the alternatives and leaves the appointment cancelled.

Use **Booking activity** to see guest updates without leaving the composer. Open the bell on a phone. **Unread** shows changes you have not marked as read. **View booking** and **Review proposal** go to the corresponding item. Close the panel to keep editing. The number beside the bell refreshes while an organizer page is visible. No push or email goes out.

Use **Links** for reusable meeting pages and existing invites, **Bookings** for requests and calendar views, **Availability** to edit hours and time off, **Calendars** for local calendars and `.ics` imports, and **Settings** for your profile and calendar preferences. A hidden listing still works for someone who has its URL. Pause it to stop new bookings. Never publish a private booking receipt or use live contact information in testing.

For an appointment you have already agreed on, open **Links**, use the link's **Options** button and choose **Book for a guest**. This works with a personal, reusable link that confirms a single meeting immediately, including hidden links. Times are shown in the schedule's zone. Choose a guest time zone in the final form.

**Book any time** starts off. Turning it on adds options outside the normal rules. A green dot means the time was open. A red dot includes the reason. You can also check a specific local time. Review any exceptions before confirming. **History** on the saved booking shows which restrictions were overridden. Anveio does not email the guest or change your weekly hours.

For a separate share URL on a reusable link, open **Options → New private link**, or **Privacy** in the link editor. Pick the number of bookings or choose Unlimited. Add an optional expiry in your profile time zone. You can edit, close or revoke the link later. Anyone with that URL can use it while open. A private link does not hide the original meeting page.

## Scope for Anveio

One person manages one company calendar. Signing in opens the one-off composer. There is no workspace enrollment or account creation. The preview uses separate local storage.

The original research and implementation included local team, intake, fixed event and service directory features. These are preserved in the ledger and the source for regression coverage. They are outside the primary single-organizer navigation. No roster entry has an account or receives any authority. A new workspace does not offer host assignment, service publishing or team filters. The ledger tracks the broader reference surface separately from the personal scheduling requirement.

- [What was actually observed](research.md) separates the live site, service documentation, public code and Anveio decisions.
- [HTTP guide](api.md) covers selection, booking, management, errors and API differences.
- [Anveio OpenAPI 3.1.1](anveio-v2.json) describes 110 personal operations. Every operation runs against an isolated database. **Calendars → Calendar API** downloads a contract for the current environment.
- [Sharing and embeds](embedding.md) covers email suggestions, single-use choices and integration with a website.
- [Personal API comparison](cal-personal.tsv) pairs each operation in the Anveio contract with a Cal operation where possible. See the [comparison guide](api.md#reading-the-personal-comparison) for differences in request and response fields and the checks this leaves open.
- [Operation inventory](cal-v2.tsv) contains every method and path from the pinned Cal.com v2 OpenAPI snapshot. `partial-tested` means a corresponding HTTP method and path pattern succeeded in our local handler suite. `gap` means no tested counterpart. No row asserts full schema compatibility, provider delivery, or validation against Cal.com's hosted backend.

### Searchable offline report

The [report generator](../../src/anveio/web/scripts/calendar-report.mjs) combines the product ledger below with the two TSV comparisons and the OpenAPI contract. From the worktree root, run the following to save a self-contained HTML file or validate it in three headless browsers.

```sh
mkdir -p .guardian/calendar
node src/anveio/web/scripts/calendar-report.mjs > .guardian/calendar/Anveio-Coverage.html
node src/anveio/web/scripts/calendar-report-check.mjs
```

Open the HTML file without a server. Choose **One-off workflow** under **Show** in Product or Personal API to follow an invitation. In **Cal.com inventory**, filter to **No tested counterpart** to review gaps. Where a personal comparison exists, the **Compare** button opens its request and response fields. The report summarizes recorded evidence. Generating it neither reruns the product tests nor reads the calendar database.

## Product ledger

| Area | Implemented locally | Verification | Outstanding |
| --- | --- | --- | --- |
| Single organizer | One-off first, personal reusable links, personal calendar and booking filters, compact navigation, optional templates | Desktop and mobile browser tests open a fresh workspace and verify the available controls | No multi-user identity management intended |
| Book for a guest | Personal link, selectable length, normal or expanded availability, custom local start, guest zone, explicit review and private history | Desktop and phone, competing conflict, lost response, approval reset, off-grid start, protected holds and absences | Single instant-confirmation meeting only. No notification or provider write |
| Time off | Private by default. Review the affected personal meetings and one-off options. Optionally publish an icon and message on reusable pages. | Browser creation and editing, mobile removal, hidden notes, held and explicit options, preserved meetings, UTC and date-line checks | Time off never redirects to another person or cancels a meeting. The browser requires a fresh review if the affected list changes. |
| Profile photo | Local crop preview, position, zoom, removal, undo and display-name matching | Synthetic images in Chromium, WebKit and Firefox, malformed and stale updates, normalized WebP, private source file, metadata removal by re-encoding, two PostgreSQL writers and expired URLs | Public after save. No image hosting service, arbitrary remote URLs or camera access |
| Public appearance | Separate dashboard and guest themes, rounded or sharp controls, two accent colors, layout defaults, per-link overrides and previews | Save from two devices, near-threshold contrast, month, week, column and a mobile confirmation and receipt in Chromium, WebKit and Firefox | No branding removal, language selector or public profile banner. The small layout preview uses sample dates |
| Personal calendar settings | Default schedule, 12/24-hour organizer clock, any weekday as the start of the week, optional override on a link | Two browser sessions editing separate fields, guest clock isolation, stale schedule checks, keyboard navigation and all 49 week-start combinations | English labels and runtime IANA zones. Native time inputs follow the device locale |
| Travel | Schedule a different zone for the default working hours, with an inclusive end or an open return date. New invitations can use destination time. Explicit offers keep their instants. | Desktop and phone editing, stale versions, date-line conflicts, time finder, optimized slots, held starts, folds, gaps and direct claims | Trips follow the saved default schedule. Other schedules, meeting limits, days away and the calendar display keep their own time zones. |
| Week picker | Compare available starts every 15, 30 or 60 minutes, open from an empty half hour on the organizer calendar, and pick across weeks | `CALENDAR_CASE=weekPick` covers pointer, keyboard and touch selection, an off-screen conflict, clock transitions and one-off acceptance. API cases check that private titles stay out of the grid. | Anveio interaction. Busy reasons summarize conflicts for the full proposed duration. No external guest calendar is read. |
| Find times | Search your current schedule for up to 28 days, optionally restrict to guest-local hours, keep manual picks and review alternatives | API boundaries, simulated provider, independent time-zone comparison, keyboard, mobile and intervening conflicts | No guest calendar data. The comparison zone is for the sharing preview only |
| Optional setup | Personal public address, device zone, separate schedule zone, working hours and a summary of calendar checks | API rollback, stale tabs, blank inputs, mobile walkthrough and existing bookings and overrides | Anveio screen. No first-run hosted comparison or account provisioning |
| Quick search | Find a page, link or booking by title, tag or primary guest. Open a result with the keyboard or tap it on a phone. | Large booking history, consumed links, email lookup, offline retry, keyboard focus and mobile booking review | Up to eight links and eight meetings. There’s no search of notes or private replies. |
| Home and direct review | Compact daily counts, six upcoming meetings and focused appointment review from a search result, status page or activity item | Small response test with 1,001 records, browser approval, note changes, broken links, a separate group roster check and count changes at midnight | The full booking list and the calendar still have separate costs |
| Link list and editors | The list shows 25 summaries per page, with tags and used-invite status. The server filters before paging. Link actions fetch settings and private aliases for the selected link. New-link templates use only reusable links | Response isolation and size checks, delayed searches and deletion on a last page in `CALENDAR_CASE=linkPages`, browser coverage for pending status, tags, private links, embeds, editing and reuse | Link settings are private owner data. There is no delegated link administration |
| Booking history | Server-side filtering, sorting and paging. Open a meeting or proposal for details. Search older links on demand. CSV export covers all matching pages or the visible calendar range. | `CALENDAR_CASE=bookingViews` on a phone, cross-window edits, out-of-order search replies, midnight boundaries, access checks and a 2,000-meeting benchmark | Filter controls, open invitations and pending proposals still grow with active work. CSV is generated in memory. |
| Booking activity | Private count, recent guest changes, unread filter, deep links and per-update or page acknowledgement | API privacy and expiration, idempotent retries, two PostgreSQL connections, stale tab, mobile and desktop changes and prompt review | Latest change per meeting or proposal and active suggestions within 30 days. Uses visible-page polling only. No live notifications outside the organizer page |
| Personal defaults | Versioned preferences for the title, location, duration, time format, notice, buffers, holds, approval and extra guests | Private API projection, bad inputs, stale update, mobile creation, restore and existing-link view | Applies to new drafts in the UI. Direct API creation uses explicit input |
| Private working draft | One explicit, versioned owner draft, even without any dates. Resume on the same workspace, update or delete, then create a link. | Browser tests with two sessions, a narrow phone, stale edits, lost save and publish responses, no form contents in web storage. Competing PostgreSQL updates and creates. | Only one new invitation at a time. Edits to existing links have separate save recovery. Draft availability can change. |
| Reuse a one-off | Start again from an existing invitation, including a closed one, with an option to start fresh | API projection, pending and expired meetings, existing holds, restricted email rules and mobile browser flow | Uses the default calendar and leaves the location, description and deadline empty |
| One-off status | Private organizer URL, preview choices in a second time zone, copy available times, see holds, approved and pending bookings, cancellations and moves | API lifecycle and data minimization, browser reload, holds, confirmation and phone status | Refresh while the page is visible, no push notifications |
| Booking page metadata | Public profile and link Markdown, slots and booking examples, HTML summaries, schema.org and embed instructions | Synthetic public, hidden, aliased, phone-only, consumed and approval cases, markup escaping and browser checks with JavaScript disabled | Sequence pages do not expose these documents |
| Calendar copies | Organizer compose preview with time-only default, per-link destinations, custom title and answer variables, inherited host and guest descriptions, private host reminders, hidden shared-calendar details and organizer default guests | Browser checks on generated URLs with no navigation to a provider. Handler and calendar-file tests for inheritance, moves, cancellations, pending locations, guest redaction and destination ownership | Compose links open an external editor. Private control links and organizer email are excluded from exports |
| Guest receipt recovery | Keep the private receipt and other meetings in a series when moving one occurrence. Check the latest version after a lost reply or concurrent edit. Keep a visible stale-data warning during a failed refresh. | Chromium, WebKit and Firefox simulated an interrupted move, stale cancellation, dropped cancellation reply, offline receipt and series move | A verification read reports the current state. It cannot tell who made a change. |
| One-off replacements | Offer one to three different times on the same private booking, with live checks, both time zones and a copyable message. Honor the invitation’s hold preference. | API, browser, expired options, concurrent changes, lost responses, pending meetings, withdrawal and receipt privacy | The exact replacement list is an Anveio addition. No email goes out. |
| Flexible meeting lengths | A new start and offered duration can be selected together. A failed change preserves the original time. | Guest and organizer edits on one receipt, overlap and duration cap checks, restricted aliases, fixed sessions and stale saves | A change at the same start requires a separate workflow. No automatic delivery |
| Rescheduling and cancellation | Time cutoffs, past moves, required reasons by role, series and sequence cancellation checks, and a fresh booking from eligible cancelled receipts | Handler tests cover timing boundaries, guest and staff policy, clearing previous attendance, no partial series changes and private link revocation | Rebooking a routed meeting or sequence requires returning to its original form. No notification delivery |
| Stalled requests | Bounded reads and writes. A keyed save can retry once using the same request. | Client tests for cancellations, malformed replies and hung responses. Three browser engines withheld a hold reply and a booking reply after each database commit. Each run saved one booking. | Browser timers can pause while the device is asleep. A timeout by itself cannot establish whether a change was saved. |
| Guest calendar comparison | Optional browser-only iCalendar comparison. Busy markers follow the chosen time zone and also appear during recurring meeting review and replacement | File limits, clock changes, half-open intervals and the `comparison` browser case check requests, storage, tool results, reload and embedded behavior | Static exports only. No calendar authorization, real-time provider lookup, upload or automatic exclusion |
| Guest time on the organizer’s screen | Show the attendee’s local date and time on Home, the booking list, meeting details, one-off status and calendar descriptions when the zones differ | Cross-zone and same-zone browser cases, Tokyo next-day conversion, repeated hour, midnight in Kathmandu, 12/24-hour display and private response checks | Uses the zone at booking time. Calendar cards keep the compact primary label |
| Guest time display | Browser clock preference, 12/24-hour switch, zone change on the current page, repeated hours labeled by offset and full ranges explaining a clock change | Guest picker, held time, reload, confirmation and rescheduling in Chromium, WebKit and Firefox. Separate fold, gap and half-hour cases | A chosen hour format persists only where browser storage is available. A zone change stays on that page |
| Organizer date rollover | While a draft stays open, the date picker moves past yesterday and clears an unfinished custom start. It never shifts a selected instant. | A suspended page crossing New Year in Pacific time, with the browser clock controlled. Chromium, Firefox and WebKit retained the title and selection and sent no writes. | The server rechecks availability on save. |
| Following a second suggested time | Compare the current hold with the linked time. Keep the original deadline, switch in one transaction or release and choose again. Hidden and prerendering documents wait for activation. | Concurrent replacements and stale releases. Browser tests simulate document state, observe HTTP writes, drop a switch response and confirm the final choice. In a separate native Chromium prerender test the listing loaded with no writes before activation and a single hold afterward. | Anveio behavior. Visibility checks do not detect every automated link visitor. Different tabs do not ordinarily share session storage. |
| Interrupted time selection | Private hold recovery, server-relative countdown, recheck when expired and in-memory answers while changing times. **Clear answers** removes the entries. | Repeated requests across two PostgreSQL pools. Three browsers lose both hold replies and the release reply, reload, simulate a clock four hours ahead and change times. | Reloading clears answers. A lookup needs that tab’s storage after a reload. A hold is temporary and does not guarantee a booking. |
| Formatted description | Optional visual editor on one-offs and reusable links with headings, flat lists, emphasis, links and undo. Structured data for the guest page and text fallback for exports. | Handler, render and editor tests cover clearing old links, literal markup, size limits, invalid URLs, drafts, line breaks, undo, mobile and preview. Browser tests block external requests. | No rich paste, remote images, nested lists, automatic links or Markdown conversion. |
| Meeting locations | One-off and individual reusable links, private address, meeting link, organizer phone and custom place options, three guest-supplied kinds, public labels and guest preview | Handler cases and three browser engines cover duplicate labels, drafting, stale choices, guest input, approval and private details in responses | No automatic conference creation or provider lookup. Seated links use a single location. |
| Replacing times during a guest visit | When an edit releases the guest’s hold, stop the clock and return to the latest choices. The guest can keep answers for a time-only change or choose a blank form. A changed organizer or form resets the answers | Mobile browsers cover two edits in succession, a dropped refresh, closure during review, an optional reset, an old deep link and a successful second choice | No saved answers after a reload |
| Competing acceptances | If someone else accepts a one-off, stop the timer, clear the tab’s hold reference and show that the invitation is closed. Recheck open forms on return and reconnect | Three browser engines simultaneously submit three different held choices. One HTTP 201 with a private receipt and two HTTP 410 replies. Separate checks cover a delayed successful save, pause, resume and a failed read | A disconnected browser can show a stale form until it reconnects or submits. Browser timers can pause in the background |
| Live guest choices | One private API read returns the current invitation and its time options. Open guest pickers and receipts refresh when visible. The form pauses refresh while someone is typing. | All three browser engines exercised a temporary hold, an organizer edit before selection, approval and cancellation in another context | Polling and visibility changes, no outbound alerts |
| Guest preview | Inspect the public summary, dates and questions before creating a one-off. Includes a narrow layout and visitor zone control. | Browser checks on desktop and a 320px viewport, hidden location, disabled submission, no prefill from the address bar, no API writes | Anveio design. This shows the current draft with a disabled form. It does not model holds, pending changes in another tab or the guest's browser settings. |
| Guest time proposals | Multi-select on reusable links, private review link, withdrawal, open proposals in Bookings, host decision, availability recheck and acceptance | API races, stale aliases, validation, expiry and guest controls. Chromium and WebKit exercise two conflicting proposals, acceptance, decline, and private status | Hosted UI count setting and public schema verified separately. No live sending or production confirmation. No proposal reservations for anonymous requests |
| Guest alternatives on a one-off | The guest can suggest different times without a booking. An owner sees conflicts, chooses replacements and reviews the edited invitation before updating its original URL. | Retry after a lost response, simultaneous submissions through separate PostgreSQL pools, private busy time, guest and organizer clocks, reuse of the original link | Anveio addition. Suggestions are anonymous, limited to three active sets per link version and shown in the app only. |
| One-off invitations | One to three exact options, custom starts and durations, zone conversion, explicit local deadlines with gap and fold handling, conflict explanations before saving and in Bookings, advisory working hours, meeting buffers, minimum notice, edit/pause, copy link or message, reserved alternatives, release from Bookings, bounded form hold with reload and in-place recovery, booking, receipt, reschedule, cancel, recovery after a lost save response and a ten-minute guest receipt lookup after an interrupted confirmation | Desktop, touch and keyboard selection, mobile guest, lost replies and tab reload, API, concurrent PostgreSQL writers, SQLite restart | No email delivery or identity verification |
| Default booking questions | One-off and reusable form editor, full or split name, email or phone or both, guest and note controls, topic, change reason and prefill settings. Sequence forms collect shared answers once. | API version, replacement, visibility, invalid contact, domain rules, differently formatted phone numbers, limits, contacts, attendance, segment privacy and required reasons. Local phone-only booking and move in Chromium and WebKit. | Phone numbers are format-checked only. Neither channel proves identity or delivers a message. |
| Custom questions | 13 input types, identifiers, placeholders, prefill locks, conditional choices, answer validation, email rules, per-question visibility, order controls, routing and registration forms | API validation for each type, browser creation and mobile confirmation with repeated query parameters, conditional clearing and private review | Prefill locks are a UI convenience. Only booking pages read link parameters. No proof of address ownership. |
| Private links | Separate URLs, editable use caps and deadlines with a zone-aware date picker, current count, status, explicit reopen and revocation | Two organizer tabs, guest booking, use limits, earlier link cutoff, expiry, interrupted create and close, stale edits and removal | Existing bookings survive revocation. No proof of who received a URL. Time-restricted offers cannot be reopened after use |
| Reusable links | Public profile and slug, visibility, duplicate, private aliases with use caps and expiry, embed snippet, duration choices, location masking, custom questions and conditional answers, preview, theme, layout, week start, zone lock, link changes, separate calendar descriptions and three public WebMCP tools | API CRUD, browser link setup, public directory, three layouts, native browser tools, form and pending review | Full visual customization, translation and marketplace publishing incomplete |
| Personal guest messages | Local approval, confirmation, reschedule, location change, decline and cancellation drafts. Optional private link, location and iCalendar snapshot | Status, privacy, Unicode and MIME tests. Mobile review, stale booking protection, copy and download in three browsers. Independent parsing of a synthetic download | No sending, automatic calendar updates or live mail client checks |
| QR codes | Generate an optional PNG in this browser for a one-off, personal link or profile. Only the guest URL is encoded | A mobile booking from a decoded invitation, decoded displays and downloads in all three browsers, plus a separate ZBar check | No physical camera or print test |
| Sharing | Email previews, recipient-free .eml downloads, rich and plain clipboard formats, deep links to suggestions, restricted three-choice aliases, inline and dialog website widgets, appearance controls, prefill and event listeners | Handler tests for restrictions, built browser tests for email and separate-origin embeds | No mail delivery, external provider testing or Cal.com SDK compatibility guarantee |
| Booking windows | A fixed number of calendar days or weekdays, the next dates with openings, an inclusive range or no cutoff on a personal reusable link | Cross-browser hold and release, mobile date editing, guest and direct claim checks, an independent Python comparison in 1,024 time-zone pairs | Rolling windows look ahead 61 days. The public page loads one year for links without a cutoff. The link’s zone defines a day. |
| Availability | Weekly grid and exact times, versioned schedule editing, default schedule, split days, selected weekday copies, multi-date overrides, a dates-only mode, a past override archive, time off, blocked times, lead time, interval/offset, buffers, rolling and fixed dates, frequency and duration limits, busy conflicts, holds, optimized start times, windowed availability for dense grids and hour filtering | API including the published interruption and rounding examples, handheld and desktop previews, archived dates, concurrent edits, time zone gap/fold and fractional offsets | No external holds or verified live sync |
| Private Google copies | Optional organizer-only review of each time, move and removal on a separate secondary calendar. Changed external events are left alone. | Simulated Google requests, conditional updates and deletion, lost replies, retries, two PostgreSQL pools, phone UI against synthetic API results. [Integration boundaries](api.md#optional-private-calendar-copies) | Disabled. No live Google calls, automatic writes, attendee list, provider identity verification or synchronization. |
| Personal Google conflict checks | Optional read-only free/busy adapter for personal invites, reusable links, holds, approvals, reschedules and meeting buffers. Cached browsing and fresh checks before saving. | Simulated provider responses, two PostgreSQL connections, cache expiry, missing calendars, blocked starts and a failure during confirmation. See [integration boundaries](api.md#optional-google-conflict-checks). | Disabled. No account or token configured, provider call, event write or OAuth flow. Actual provider behavior remains unverified. |
| Calendar connections | Read-only iCalendar snapshots, selected conflict calendars, stable destinations, bounded recurrence coverage, approval checks, local event editing and export, busy-time queries | Handler tests for exceptions, position rules, cancellations, DST, duration, conflicts during approval, refresh safety and edits. Independent Python comparison below. Browser checks cover the request body, conflict toggle and a writable calendar | No automatic file refresh, live tests, conference creation or write-back to an imported calendar. Only a subset of recurrence rules is accepted |
| Concurrent review | Keep unsaved private text during a refresh, compare the two versions and block an earlier cancellation on a moved booking | Two organizer clients with and without a pre-save refresh, fresh review and explicit follow-up in three browsers | Draft text lives only in the open dialog |
| Booking lifecycle | Review, decline, guest or host changes, cancellation with a replacement request, attendance, internal notes, history, typed and tagged guests, local calendar references, seat capacity, atomic repeats, cancellation of later repeats, filtered lists, CSV, ICS and calendar compose URLs | Handler and browser journeys | No automatic conference creation, recordings, transcripts, email verification or payments |
| Organizer calendar | Day, week and month alongside the booking list. Drag in day or week, review a new time, then confirm. Includes date navigation, filters, cancellations and exports. Optional overlay of selected calendar snapshots, local busy times, time off, temporary holds, reserved options and meeting buffers. Reviews possible overlaps on the same schedule. | Handler and browser tests cover folds, gaps, skipped days, booking changes, personal conflict review and overlapping blocks. Provider feed simulated separately. | No live sync. A copied booking may appear as a potential conflict. Day and month rendering and overlays are Anveio decisions |
| Recurring meetings | Choose the number of meetings, review all dates, see local clock changes, replace busy dates, resume a held series after refresh and download the confirmed dates together | Handler checks, transaction tests and `CALENDAR_CASE=repeats` cover clock gaps, lost replies, a touch-screen flow, a separate-origin embed and cancellation | Personal links only for the advanced review. No outgoing invites, paid or seated series. The count and replacement limits are Anveio choices |
| Group seats | Shared appointment with individual receipts, live remaining counts, per-seat review, location changes, guest cancellations and moves, private-by-default guest names | API cases cover atomic review, holds, closed seats, capacity and privacy. Chromium and WebKit confirm two people and reverse a single approval | Group and individual UIDs differ from the hosted schema. Full times are omitted. No charges or email delivery |
| Host assignment | Personal, collective, weighted round robin with priority, host selection, automatic and specific reassignment, private override audit, conflict explanations and organizer moves | API tests including simultaneous appointments, per-host grids, hold protection and browser checks including repeated wall times | Host records are local scheduling resources, no user accounts, team invitations, org roles or provisioning |
| Teams | Local rosters and profiles, per-link schedules and weights, fixed and rotating hosts, automatic assignment to current and future members, team and individual caps, shared and per-link pools, precise time off | Handler tests for team boundaries, holds, limits across zones, reassignment and nested resources. Browser creates a team, configures limits and books through its profile | Paid Cal.com UI was gated by a trial. No membership, identity, access, billing, delegated coverage or managed templates |
| Sequences | Team links arranged into two to five consecutive meetings, one guest form, live availability across hosts, a group receipt plus independent appointments and atomic group changes | Handler checks include fallback host selection, booking conflicts, retry safety, stale revisions and invalidated catalog entries. Both browser engines exercise scheduling, moving and cancelling after link removal | Based on published documentation. No paid management UI comparison, partial holds, payments, seats or repeat sequences |
| Reporting | Date dimensions, comparisons, daily trends, CSV, interactive chart and drill-down, host and guest attendance, scoped host, team, link, duration and pool limits | Handler cases for scopes, time zones, leap days, pending seats and shared host attendance. Chromium, WebKit and Firefox drill down, change dates and view capacity | No external organization data, ratings or surveys. Dashboard design is local. Scope maps to one workspace |
| Private tags | Color-coded labels, link scopes and filters, new-booking snapshots, independent meeting edits, search and saved tag filters | Handler checks cover guest redaction, private edits during a hold and preservation after a move. Browser tests cover link and booking controls, a saved view and mobile edits | Colors derive from names. No shared directory or tag permissions |
| Contacts | Suggested guests, recently met, deliberate saves, filtering, tags, favorites, private notes and history | API and browser save from a booking | No contact provider sync |
| Workflows | Link scope, eight booking triggers, relative timing, sequential steps, conditions, message variables, contact saves and a local outbox | Handler and browser tests, including series rollback and obsolete reminders | Due entries are previews. No outbound transport, paid triggers, live translation or external jobs |
| Webhooks | Workspace and link subscriptions, selected lifecycle events and payload previews | API and browser tests with external requests blocked | Zero network attempts. No secrets, signatures, retry engine or HTTP delivery |
| Event pages | Custom cover, speaker lineup, agenda presenters, photo library, media and stream links, theme and eleven animated background options | Handler tests, concurrent PostgreSQL replacement and cleanup, organizer upload and phone view on both engines | Visual effects are Anveio interpretations. Static raster output only. No livestream hosting, external media requests on load or hosted poster editor comparison |
| Guest updates | Private invitation drafts from contacts, tags and earlier guests, recipient preview, email or phone RSVP, going or maybe, filtered message previews and cancellation | Handler cases cover limits, status changes and delivery boundaries. Chromium and WebKit cover duplicate addresses, tentative RSVP and a scheduled preview | No delivery, sender verification, personal invitation URLs, opt-out provider, or background dispatch |
| Event hosting | Team event rosters, candidate search, calendar conflicts per host, team listings, private co-host draft list with ordering | Handler tests check roster membership, stale ordering, search, cross-schedule constraints, holds and rotation. Both browser engines cover the editor, co-host drafts and mobile team listing | No accepted co-host identities, mail links, user rights or hosted team editor verification |
| Fixed events | Drafts and local registration, public and unlisted pages, agendas, sessions, locations, capacity, guest questions, registration windows, approval, private receipts, guest list consent, ten-minute waitlist offers, QR passes, check-in, export and history | API and two-guest browser journeys, including elapsed holds, location queues, cross-product conflicts, DST and reading a guest QR image, repeating and undoing check-in | No sending, payment processing, map integration, automatic provider links, co-host accounts or attendee account tabs |
| Routing | Conditional form fields, ordered routes, fallback, external link or message, host subsets, dry runs, private submission history, booking trace, conversion and period reports, CSV and three webhook previews | API and browser from creation through a mobile fallback and a completed handoff, including stale response and host constraints | No CRM owner lookup, external forms, automated redirects, member attribute sync or shared organization permissions |
| Saved views | Named personal and team booking views, defaults, search, advanced filters, sorting, additional details, paging, expiring filter references and a local phrase parser | API and browser checks for two contexts, team boundaries, defaults and deletion | No team permissions or AI provider. Column sizing is stored only. No application-layer encryption for filter records |
| Discover | Opt-in online or local service listings, city and postal search, category filters, live upcoming times and prices, selectable cards, account or device favorites and a direct path to booking | Handler cases for visibility, search, time zones, ownership and price snapshots. Chromium and WebKit check listing, search, favorites, booking and removal, including 320px layouts | Local catalog only. No geolocation, maps, distance ranking, personalized recommendations, ratings, paid placement or payment collection |
| Owner browser access | One Calendar token, bounded sessions, explicit organizer requests and cross-tab sign-out. Loopback rejects tokens. | A live session through the edge survived a service replacement and was revoked. A separate synthetic browser test covers the form, booking and receipt. | No delegated access, password reset, automated rotation or OAuth sign-in. |
| Personal API contract | Machine-readable invitation, booking, guest proposal, availability, profile and organizer operations | Request and response schema checks through the in-process handler and the built HTTP server, including unauthorized calls | Documents a subset of Anveio. Other local features and the hosted Cal.com API have separate coverage. |
| Platform | Same-origin API in TanStack Start, dedicated production service on retained encrypted storage, local SQLite previews and a separate PostgreSQL adapter | Built server journeys, transaction tests, live routing, storage readiness and session checks | One production writer. No high availability, verified off-site restore, enterprise tenancy, billing, apps marketplace, mobile clients or hosted agent service. |

## Verification

```sh
# Run the same in-process handlers used by the web routes.
CALENDAR_COVERAGE=check vp test run src/anveio/web/scripts/calendar.test.mjs
# Optionally exercise PostgreSQL too, with a local initdb executable and sibling pg_ctl.
# For macOS arm64 after bazelisk build //tools/postgres:dist
CALENDAR_TEST_INITDB="$(bazelisk info output_base)/external/+http_archive+postgresql_darwin_arm64/bin/initdb" vp test run src/anveio/web/scripts/calendar.test.mjs
vp run @guardian/anveio-web#build
node src/anveio/web/scripts/calendar-unconfigured.mjs
node src/anveio/web/scripts/calendar-tenant.mjs
CALENDAR_CASE=contract node src/anveio/web/scripts/calendar-e2e.mjs
CALENDAR_CASE=assistant CALENDAR_NATIVE_TOOLS=1 node src/anveio/web/scripts/calendar-e2e.mjs
node src/anveio/web/scripts/calendar-e2e.mjs
CALENDAR_BROWSER=webkit node src/anveio/web/scripts/calendar-e2e.mjs
CALENDAR_BROWSER=firefox node src/anveio/web/scripts/calendar-e2e.mjs
```

The `assistant` case uses the same page, endpoint and DOM tool registrations as the guest booker. By default the runner captures the registrations so it can test stale handles and canceled actions on all three engines. With `CALENDAR_NATIVE_TOOLS=1` it additionally launches Chromium with the WebMCP Blink feature enabled, tests a fresh context using `document.modelContext.getTools()` and `executeTool()`, and checks that entering the form removes the tools and Back restores them. Browser support varies.

The unconfigured test starts the built Node entry point on loopback with an empty working directory and no storage settings. It expects ordinary health checks, the existing `/deck` redirect and private 503 responses for calendar reads and writes. For a production packaging check, `bazelisk build //:workspace_lint //src/anveio/web:image` builds an OCI layout locally. Pass the extracted `app` directory from `bazel-bin/src/anveio/web/anveio-web-output.tar` as the script’s only argument to check the isolated build. This workflow needs no registry push or cluster changes.

The tenant test exercises the built server and an isolated SQLite file with a fixture verifier. The browser sees the canonical HTTPS URL through a loopback interceptor. The test covers sign-in, three choices, single acceptance, storage after restart, a private receipt, a closed public link, guest isolation and logout. No production key is involved.

The optional PostgreSQL test initializes a disposable cluster in a private temporary directory, with only a Unix socket. It checks competing claims on the same and different invites, overlapping holds and idempotent retries from two pools. The browser script runs the built server on a fresh loopback port with its own database, isolated browser contexts and network restrictions. Screenshots land under ignored `.guardian/calendar/`. Keep testing separate from the persistent preview.

For an independent time-zone comparison, pipe Python 3.11+ with current IANA zoneinfo data into the TypeScript checker on Node 26. It compares every minute of selected ordinary dates and transition days, including gaps, repeated hours, fractional offsets and a skipped date. The runner exits on discrepancies and on incomplete input. Check the installed tzdata if the two runtimes disagree. [IANA release 2026f](https://data.iana.org/time-zones/tzdb/NEWS) changed Cuba's 2026–27 winter. The application corrects this specific season for older runtimes.

```sh
python3 src/anveio/web/scripts/calendar-zones.py | node src/anveio/web/scripts/calendar-clock.mjs
```

A second implementation of the one-off rules uses Python sets of occupied minutes. It chooses two overlapping invitations from a shared grid. Every step compares the guest’s actual options to the private organizer’s available times and the model’s expected result. It exercises 256 traces of 32 steps including pauses, releases, edits, competing holds, switches, deadlines, stale changes, approval, rejection and cancellation. This checks a set of sequential histories. The concurrent tests below exercise separate transactions.

```sh
mkdir -p .guardian/calendar
python3 src/anveio/web/scripts/calendar-life.py > .guardian/calendar/lifecycle.jsonl
CALENDAR_LIFECYCLE_CASES="$PWD/.guardian/calendar/lifecycle.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs -t 'minute-set lifecycle'
```

The optional scheduling comparison enumerates real UTC minutes independently of the application. It covers split weekly windows, date overrides, buffers, notice, other invitations, the date line, skipped and repeated hours, and the results after holding and booking the first available start. A Latitude run on December 28, 2026 matched all 624 generated scenarios. It checked 15,296 draft times and 19,739 starts before occupation, then repeated the check after holding and booking in 427 scenarios. The same independent implementation agreed on 6,520 starts matching guest-local hours. It also checked that 561 recommendations belonged to the matches, did not overlap and filled as many open choices as possible. Python and the app need compatible time-zone rules.

```sh
mkdir -p .guardian/calendar
python3 src/anveio/web/scripts/calendar-scenarios.py > .guardian/calendar/slots.jsonl
CALENDAR_SCENARIOS="$PWD/.guardian/calendar/slots.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs
```

An independent repeat check uses Python's month lengths and zone database to compare the full held series, including end-of-month and leap-day anchors, clock gaps and folds, and all 20 intervals for each frequency. The F4 comparison on 2026-12-28 matched 2,122 series and 24,744 dates in 32 zones, including 60 missing and 122 ambiguous minutes. Counts can change with the IANA data.

```sh
python3 src/anveio/web/scripts/calendar-recurring.py > .guardian/calendar/repeat-dates.jsonl
CALENDAR_REPEATS="$PWD/.guardian/calendar/repeat-dates.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs
```

For a separate check of booking windows, Python calculates each date's rank using the schedule and link time zones, minimum notice, busy intervals and weekday rules. The December 28 F4 run matched all 14,147 open starts across 1,024 zone pairs and agreed on 990 allowed and 1,001 disallowed direct selections.

```sh
python3 src/anveio/web/scripts/calendar-horizon.py > .guardian/calendar/horizon.jsonl
CALENDAR_HORIZONS="$PWD/.guardian/calendar/horizon.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs -t 'compares booking windows'
```

The travel comparison walks the UTC timeline with Python's zoneinfo. It covers all 1,024 ordered pairs of 32 home and destination zones and adds clock-change examples. The December 28 F4 run compared 85,392 starts in 1,500 scenarios, including 476 additional checks with optimized slot placement, with zero differences.

```sh
python3 src/anveio/web/scripts/calendar-travel.py > .guardian/calendar/travel.jsonl
CALENDAR_TRAVEL="$PWD/.guardian/calendar/travel.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs
```

A separate count and duration check uses the same generator with `--limits`. It independently counts each calendar period for the owner and event time zones, including all 49 owner and link week-start pairs, past appointments, pending requests and cancelled or rejected records. On Latitude, all 1,690 cases agreed on 60,840 proposed one-off times and the exact sets of eligible reusable starts (33,798 across the cases). It also made 308 successful and 1,687 rejected synthetic claims. The fixture seeds an isolated database per case and exercises the handlers.

```sh
python3 src/anveio/web/scripts/calendar-scenarios.py --limits > .guardian/calendar/limits.jsonl
CALENDAR_LIMIT_CASES="$PWD/.guardian/calendar/limits.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs
```

An optional F4 run of the synthetic scenario generator uses `f4 -j 2 -t 240 -i src/anveio/web/scripts/calendar-scenarios.py -- python3 src/anveio/web/scripts/calendar-scenarios.py` with the same output redirection. Its only input is that source file. Keep account information, database files and credentials off the worker.

The iCalendar comparison generates monthly working-day patterns and local and elapsed durations around time-zone changes. On Latitude on December 28, 2026 the first run disagreed on 930 of 2,512 synthetic imports. The corrected implementation matched 9,376 intervals in all 2,512 files across 17 zones. It runs without any customer exports.

```sh
mkdir -p .guardian/calendar
python3 src/anveio/web/scripts/calendar-import.py > .guardian/calendar/import-cases.jsonl
CALENDAR_IMPORT_CASES="$PWD/.guardian/calendar/import-cases.jsonl" vp test run src/anveio/web/scripts/calendar.test.mjs
```

The minute-grid regression uses a 366-day window with 261 weekdays at 480 available minutes per weekday. It compares the visitor's seven-day window against an equivalent full response and separately tests a 26-hour time-zone difference and clock changes. To time the date index and first page in the local handler, use `CALENDAR_BENCHMARK=1 vp test run src/anveio/web/scripts/calendar.test.mjs --reporter=verbose --silent=false -t 'indexes a full year'`. This excludes network and rendering time.

To refresh the ledger after adding tests, run the entire API suite with `CALENDAR_COVERAGE=write`. Review the TSV diff. The script uses the checked-in list of operation names by default. To recreate that list, also point `CALENDAR_REFERENCE_OPENAPI` at a local copy of the pinned [public schema](https://cal.com/docs/api-reference/v2/openapi.json). The script checks its SHA-256 before accepting a new baseline. It never sends API requests to Cal.com.

### Checking a guest's calendar

On a standalone booking page, **Check my calendar** opens a file picker. Choose a single .ics export of up to 2 MB. If an event lacks time zone information, use the zone in which that time was written. Choose **Compare times** to mark overlaps. You can still pick a busy time. Missing markers do not guarantee availability. The file may be stale, filtered or incomplete. When recurring events extend past the supported range the page shows the last checked date.

The browser reads the file in a temporary worker. The picker closes after comparison and keeps the merged intervals in memory on this page. The organizer, booking API, assistant tools and embedded frame do not receive the guest's calendar or the comparison results. Use **Clear calendar comparison**, reload or leave the page to forget it. The separate organizer calendar import deliberately saves busy intervals after review.

### Choosing how far ahead people can book

Open a personal reusable link and choose **Availability → Booking window**. For example, choose **Next dates with openings** and enter 3. If you meet on Mondays only, guests can choose from the next three Mondays with space in the coming 61 days. When someone holds the last opening on the first Monday, the next eligible Monday appears. Releasing the hold restores the earlier date. Use **Next weekdays** to count Mondays through Fridays even when full. Weekend openings inside that range remain bookable. **Specific date range** includes the first and last dates.

A one-off invite still offers up to three exact times, independent of this setting. `CALENDAR_CASE=horizon` checks the reusable editor, the guest view, holds and edits in a second browser context.

### Editing weekly hours

Open Availability and choose Week. Drag on a weekday to draw a new block, drag its body to move it or drag an edge to resize. On a phone, turn on Draw by touch first so scrolling stays available by default. Select a block or use the weekday add button for exact minutes. End at 00:00 to stay open through midnight. Switch to List for day toggles. Use Undo for recent weekly edits and Save schedule to apply the draft. Date overrides remain independent.

`CALENDAR_CASE=weekly` verifies drawing and reversing edits, collision rejection, copying, precise times, the midnight boundary, late schedules and saving from desktop and phone layouts. `CALENDAR_CASE=schedules` covers the existing day controls, split overrides, dates-only mode and stale edits.

### Taking time off

Choose **Availability → Out of office → Add time off**. Select both dates and check the affected bookings and invitation options. The dialog checks for changes every 30 seconds while visible and checks again when you save. If the affected list has changed, review the new results before saving. The form keeps your private notes. Each linked booking or invitation opens in a separate tab for review. Time off blocks new claims and leaves existing meetings in place.

Only turn on **Show on booking pages** if you want visitors to see your dates, a reason icon and an optional message. The private reason and notes stay separate from that message. The icon labels dates fully covered in the visitor's zone. A partial day shows the exact interval in the notice. Removing an entry reopens previously offered options only if they are still valid and free.

### Keeping local hours while traveling

In Settings, select **Schedule timezone change**. Choose the destination zone and the first and last day there. For an indefinite move, select **No end date**. Select **Add trip** to save immediately. Reopen a trip to change or remove it. The default schedule's weekly hours and date overrides follow the destination clock. An existing booking or a set of exact options stays at the same instant. Use the one-off picker's zone selector to inspect how any time appears elsewhere.

### Moving a personal meeting

In the day or week view, drag a future personal meeting, use the touch handle or focus it and press Shift with an arrow. The vertical step is 15 minutes. Left and right move by one local day. With a short invitation, choose one of the exact alternatives. Open a meeting and choose Reschedule for the full form. The organizer and guest times are shown before saving. Conflicts and stale versions are checked again on save. No update is sent. Group seats, series, services, sequences, team hosts, past meetings and busy overlays stay out of this shortcut.

`CALENDAR_CASE=drag` exercises pointer capture, Escape, invalid drops, protected time, exact choices, keyboard review, touch detail access and a committed save with a lost response. Chromium also dispatches touch events through its browser protocol. Clock tests cover missing dates, repeated times, half-hour changes and off-grid starts. This does not establish physical-device behavior.

### Keyboard interaction

Use **⌘K** or **Ctrl+K** to find a page, link or booking. Start typing to include calendar results. The up and down arrows move between the input and the results. **Enter** follows a focused link, or the first visible result from the search box. **Escape** closes the dialog. Search does not modify a draft. Save your changes before following a result to another page.

The [W3C date picker example](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/) and [layout grid guidance](https://www.w3.org/WAI/ARIA/apg/patterns/grid/) informed the calendar and times. The built browser test `CALENDAR_CASE=keyboard` covers navigation between months, choosing multiple times, one tab stop per grid, a live change in column count, weekend skipping and staying on the date while a real slot response is held back. Date calculations separately cover leap years, sparse availability, both week starts and bounds. These are Anveio controls. No equivalent keyboard interaction was verified on the hosted reference.

### Two app processes and a PostgreSQL restart

After building, run `CALENDAR_TEST_INITDB=/absolute/path/to/initdb node src/anveio/web/scripts/calendar-replicas.mjs` with a sibling `pg_ctl`. Optionally pass the extracted Bazel `app` directory as the final argument. The script uses a disposable Unix-socket database, two loopback web processes, synthetic data from a fresh local preview and a nonfunctional organizer digest. It does not sign in, mount real secrets or use an external provider.

Three guest holds cross between processes. Three guests try to accept at once. The checks require one booking, two closed links, receipt recovery and a safe retry on either process. They repeat after stopping and starting the database and again after replacing both processes. The two deliberately disconnected requests should log temporary failures. The test checks orderly restarts, not recovery from disk loss.

### Restoring a synthetic backup

These tests create disposable fixtures from scratch. They do not read an existing workspace, require organizer credentials or operate a backup service.

- Run `node src/anveio/web/scripts/calendar-package-check.mjs` after a build. While a confirmed booking is in a running SQLite preview with an active write-ahead log, the test uses Node’s online backup API. It checks integrity and starts a second package with only the snapshot in its data directory. A fresh guest session opens the saved receipt, the organizer sees the original booking ID exactly once, and the old invitation returns 410.
- Run the [two-process test](#two-app-processes-and-a-postgresql-restart) with `CALENDAR_TEST_RESTORE=1` in the environment. In addition to the other PostgreSQL utilities, it expects `pg_dump` and `pg_restore` beside `initdb`. It takes a custom-format dump, stops both processes and the source cluster, and restores the dump into a newly initialized cluster on the local Unix socket. It compares every resource row and a binary media fixture. A harmless update exercises the restored revision trigger before either app can install a new one. Both new app processes read the receipt and retry the original claim. The booking count stays at one.

The database checks cover a backup **taken after** the booking. An older snapshot could reopen a consumed link or undo a cancellation, sign-out or edit. For any future recovery, keep writes paused and app processes stopped, reconcile later changes and validate session state before resuming traffic. This test does not check production identity, protected backup storage, recovery to a point in time or the handling of real guest data.

### Calendar exports and international text

Run `CALENDAR_CASE=unicode node src/anveio/web/scripts/calendar-e2e.mjs` against a build. This creates a one-off with Bengali and Japanese text, books from a 320-pixel viewport, reloads the receipt and reads the organizer and guest iCalendar copies. It places a multi-character emoji across the expanded title’s length limit. This used to throw while preparing a calendar download and prevent the receipt from rendering.

The server shortens expanded text at a complete grapheme boundary. Older browsers without `Intl.Segmenter` at least preserve whole Unicode code points. Per [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.1), iCalendar exports fold at whole UTF-8 characters, with at most 75 octets on each line. The browser test checks the downloadable file, not a remote calendar import.

### Three browsers on the same invitation

After building, run `CALENDAR_CASE=race CALENDAR_MIXED=1 node src/anveio/web/scripts/calendar-e2e.mjs` with all three Playwright browsers installed. Three separate sessions wait at Confirm until every request is ready. They then compete for a single one-off on an isolated loopback database. The test reads the winner’s receipt, checks the organizer’s booking count and verifies the other tabs no longer offer Confirm or retain a timer or a reference to a stale hold. A closed link reveals no attendee details. Without `CALENDAR_MIXED`, the full suite uses three contexts in the selected engine.

Use `CALENDAR_CASE=close` with the same command to check an invitation that closes while a guest is filling in the form. The test also delays the guest’s own successful reply after the transaction commits. Returning to the tab during that delay must not replace their confirmation with a rejection.

Use `CALENDAR_CASE=changed` to replace the selected time during an active guest visit. New options always require a new selection. Changing only the private hold policy leaves the guest’s valid reservation intact. The guest can return to changed times with answers held in React memory when other booking details match. A changed organizer, meeting title or form starts a new review without those answers. The test also verifies that deleting the invite during review prevents further submissions.

### Automated accessibility checks

Run `CALENDAR_A11Y=1 node src/anveio/web/scripts/calendar-e2e.mjs` after the web build, optionally with `CALENDAR_BROWSER=webkit` or `CALENDAR_BROWSER=firefox`. For a focused check, add e.g. `CALENDAR_CASE=personal`. Playwright injects [axe-core](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md) on the isolated test pages after each screenshot. It writes `accessibility-<engine>[-<case>].json` in the ignored screenshot directory. For embedded pages it additionally runs directly inside child frames served by the test calendar. These results have a `-frame-N` suffix. The parent report may still list `frame-tested` as incomplete. The checks cover the WCAG 2.0–2.2 A and AA rule tags and include separate best-practice advisories. A detected WCAG violation fails the run. Review the selectors and reasons under `review` for tests the tool could not decide. These runs do not establish WCAG conformance or screen-reader behavior.

On December 28, 2026 the first Chromium pass reported 34 WCAG rule findings across 152 views. These are rule and view pairs, including repeated uses of shared components. Updates addressed date labels and other controls with mismatched names, contrast and [small chart targets](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), along with headings and landmarks. A second complete run, including a narrow chart, had no WCAG violations in 153 views. It still flagged a missing page heading on receipt recovery and left 265 checks for review, mainly contrast. The standalone recovery page now has its own heading. Keyboard tests exercise focus in the mobile menu and its return to the opener.

After the keyboard changes, the Chromium run had no WCAG or best-practice violations across 155 views. Of 266 individual incomplete checks, 123 were contrast checks for the hour labels against a striped background. Independently applying the [W3C luminance formula](https://www.w3.org/WAI/WCAG22/Understanding/relative-luminance.html) on Latitude to both CSS stripe colors returned minimum ratios of 5.23 in light mode and 7.41 in dark mode. Checking the most extreme permitted event colors separately found a hover problem on cancelled meetings. Hover now uses the main text color. The browser suite exercises the hover state. Other incomplete checks include overlap, decorative initials beside the profile label, gradients and embedded pages. Manual review remains necessary.

## Architecture and boundaries

- The [Calendar ingress](../../src/infrastructure/deployments/anveio/prod/calendar.yaml) routes the entire `/calendar` prefix to one instance of the Anveio web image. The [website replicas](../../src/infrastructure/deployments/anveio/prod/deck.yaml) serve shared assets under `/deck/assets` with the same pin. The [legacy route](../../src/infrastructure/deployments/anveio/prod/web.yaml) at `/cal` still redirects to the contact card.
- The file routes under [routes/calendar](../../src/anveio/web/src/routes/calendar) render client-only time-zone-aware React screens. A same-origin Nitro handler serves the JSON API. Scheduling rules are ordinary TypeScript functions shared by UI helpers and server modules. Existing Guardian web routing, Vite+, Bazel, Anveio brand assets and fonts are reused.
- Every write reevaluates against committed state in a database transaction. SQLite uses an immediate transaction and WAL. PostgreSQL uses a transaction-scoped advisory lock before reading. Exceptions roll back mutations. Data lives in resource rows with parameterized values. Writers still read the whole workspace and serialize changes. Concurrent production load, large-history queries by date, data retention and migration procedures need deployment-specific validation.
- The dedicated preview binds to `127.0.0.1` only. It creates `.guardian/calendar/preview.sqlite` under a restrictive process umask. `CALENDAR_PORT` changes its port. Local organizer access is a development convenience for trusted local processes. Do not expose this process through a tunnel or proxy.
- Unconfigured servers return 503 for Calendar operations. The live [tenant deployment](deployment.md) uses a retained SQLite file and the SHA-256 verifier of a random organizer token. The optional shared store requires existing PostgreSQL and verifier files. Both modes reject the preview header. See [owner sessions](api.md#owner-sessions).
- The dedicated service accepts the canonical host and a single forwarded HTTPS scheme from the host-network ingress. Its network policy blocks outgoing connections. The shared PostgreSQL mode requires HTTPS at the application URL and cannot be enabled by forwarded headers alone.
- Only a person with the private receipt should have its fragment. It is sent to the API by header. Downloaded calendar files carry a different identifier. External calendar buttons are optional compose links. In the default build, no provider request is necessary to book. A configured external conflict source must be reachable to claim a time.

### Repeated reads and concurrent changes

For a single organizer, the store keeps one immutable version of up to 16 MiB of serialized resource data per process. Total memory includes object overhead and in-flight requests. For a new database revision, it reads all rows again and reuses only frozen values whose IDs and serialized bodies still match. Larger workspaces bypass the cache. Every request reevaluates authorization, current deadlines, availability and applicable provider checks. Uploaded image bytes remain separate. Waitlist and reminder projections use disposable copies. All writes read the database under the writer lock.

- SQLite compares [data_version](https://www.sqlite.org/pragma.html#pragma_data_version) on the same connection and invalidates on its own commits.
- PostgreSQL uses a [statement trigger](https://www.postgresql.org/docs/current/sql-createtrigger.html) to increment a stored revision in the same transaction as each resource statement. A restored cluster can reuse a source [transaction ID](https://www.postgresql.org/docs/current/functions-info.html#FUNCTIONS-PG-SNAPSHOT). A regression test reproduces that condition and verifies the first edit becomes visible to an already running reader. It reads that value on each request and again with the rows when reloading. Concurrent reloads for the same revision share the read. The store initialization uses PostgreSQL 14+ syntax and requires permission to create the tables, a PL/pgSQL trigger function and the trigger in its own schema. No access change is made by this code. Run only against a dedicated, authorized database. The tests use a temporary PostgreSQL 18.7 cluster.
- Two connections exercise stale links, immediate sign-out, held options, booking, cancellation, rollback and changes by an independent SQL writer. Other tests recompute elapsed times and provider outages on already loaded data.

The optional benchmark uses the same disposable databases. The following results are local handler timings in milliseconds on Latitude on December 28, 2026, before the post-restore revision fix. Each read row reports the median of 11 requests after warm-up on 2,000 synthetic past meetings (about 7.8 MB of resource JSON). “Full read” forces a complete database read each time. “Reused” verifies the current revision before using committed data. No network to the user's browser or live provider is included.

| PostgreSQL handler | Full read | Reused |
| --- | ---: | ---: |
| New invite workspace | 20.26 | 0.16 |
| First 25 links | 20.42 | 0.50 |
| Bookings filters and open invitations | 20.87 | 1.43 |
| Ten recent past meetings | 18.97 | 0.32 |
| One week with one meeting | 18.27 | 0.31 |
| Whole week of 336 starts | 28.18 | 8.24 |
| Organizer preview of 25 starts | 21.73 | 1.92 |
| Search seven days | 24.78 | 3.67 |
| Guest page with three choices | 21.30 | 1.78 |
| Private receipt | 20.75 | 0.12 |

The first composer read after a profile change took 19.65 ms (median of seven). Creating an invitation and accepting a time took 38.48 ms and 37.18 ms respectively (medians of 11 writes). The 366-day date index with four active owner limits took 138 ms after indexing usage once per request, compared with 887 ms before. Both single index runs returned 260 dates. After the revision fix, the same PostgreSQL size check passed again. Creation and acceptance took 39.05 and 45.24 ms respectively, with other builds running on the worker. These timings characterize one synthetic workload on shared hardware. They do not establish production latency.

```sh
# Set CALENDAR_TEST_INITDB above for the optional PostgreSQL comparison.
CALENDAR_SCALE=2000 CALENDAR_SCALE_LIMITS=1 vp test run src/anveio/web/scripts/calendar.test.mjs --silent=false -t 'profiles the personal|serializes conflicting'
```

### Route loading

An ordinary new invitation requests profile display fields, the count of pending items and the organizer’s personal defaults if configured. Editing a one-off adds that invitation alone to the baseline. A template requests only its reusable settings. Opening search shows page shortcuts. Typing requests a limited set of matches. With three links and 1,001 synthetic bookings, the uncompressed JSON for the full workspace was 1,142,956 bytes. The composer used 160 bytes, Home used 1,207, the link list used 1,458, editing a reusable link with one private alias used 2,054 and one direct booking used 3,097. The list returns one status per used one-off. It omits attendee records, receipt IDs, private aliases, link questions and meeting locations. Home includes only the first six appointment summaries and counts. A direct link gets the selected appointment, associated settings and, for a shared meeting, basic details for just that session’s roster. The server still loads a complete snapshot on a revision change. This comparison excludes all other requests, headers and assets. Reproduce with `CALENDAR_BENCHMARK=1 vp test run src/anveio/web/scripts/calendar.test.mjs --reporter=verbose --silent=false -t 'keeps booking details'`.

In the separate 2,000-meeting benchmark each past meeting has its own link. First-page data on PostgreSQL went from 860,633 bytes for all summaries to 11,038 bytes for the first 25, including page metadata. SQLite went from 857,941 to 10,908 bytes. These are uncompressed JSON data objects on synthetic histories with short titles and no tags. Filtering precedes paging and does not put search terms in URLs.

Using the same 2,000 historical meetings, opening Bookings and viewing the first ten past meetings transferred 6,210 bytes of data on PostgreSQL (3,117 for filter choices and current activity plus 3,093 for the page). The full data previously read for this view was 5,422,185 bytes. On SQLite the corresponding numbers were 5,659 and 5,407,701. These are uncompressed JSON data members from local handlers, excluding envelopes, headers, scripts and background requests. The calendar query for a week containing one meeting took 659 bytes on both stores, excluding the separate busy-time overlay. The three Bookings timing rows above are from this follow-up run. The 2,000-meeting PostgreSQL check at `11ea8fe8` measured 6,540 bytes for the index and first page combined (3,117 and 3,423 bytes).

On the same 2,000-meeting data set, the first workspace response used 435 bytes for Availability, 352 for Settings, 263 for Calendars and 132 for the summary on Contacts. The initial filters in Insights used 3,124 bytes on PostgreSQL and 3,136 bytes on SQLite. These are uncompressed JSON data members only. The browser fetches contact lists, calendar sources, time-off reviews and report details separately. The fixture has minimal availability data. Adding hours, busy intervals and absences increases the size of that view.

`CALENDAR_CASE=payload` in the built browser runner measures JavaScript responses up to the visible one-off organizer and guest time picker. It checks that the guest never receives the host's hold switch copy or co-host editor code. For the initial route split both engines measured 234,849 gzip bytes per screen before the change, then 146,407 for the organizer and 145,090 for the guest after grouping shared icons. These are sums of local gzip sizes per script, excluding CSS, document, network latency and caches. The result varies with later features and tooling. Run the measurement on the current build for comparison.

The main invite routes use [TanStack Router’s preloadable components](https://tanstack.com/router/latest/docs/framework/react/api/router/lazyRouteComponentFunction). The router prepares the organizer and one-off composer together or just the public booking screen for a guest. Preparing the code does not fetch booking data. Receipt recovery, organizer access checks and the first availability read stay in their existing components. The initial document shows a loading message while scripts are pending and preloads one font. The non-calendar design route retains its three fonts.

To repeat the cold-start experiment on a trusted local build, use a recent Playwright Chromium installation and run this from the worktree root.

```sh
CALENDAR_CASE=payload CALENDAR_LOAD=1 node src/anveio/web/scripts/calendar-e2e.mjs
```

This mode measures the first animation frame after the guest choices appear or after the organizer’s time list has finished checking availability and an enabled choice appears. It opens a new browser context for every sample. It runs seven times per condition, first on loopback, then adding 85 ms before each intercepted request. This models request delays only. Browser startup, real network throughput, TLS, gateway behavior and mobile hardware are outside this comparison.

Without `CALENDAR_LOAD`, the same case deliberately delays the dynamically loaded booking and workspace modules. It checks the visible loading status, its removal and the single font preload. `CALENDAR_CASE=reader` also checks the summary and booking instructions in a browser with scripting disabled.
