// Exercise the production build in a private loopback process. Always use
// separate browser contexts for the organizer and anonymous booker.
import { strict as assert } from "node:assert";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit, firefox, expect } from "@playwright/test";
import { lostFlow } from "./calendar-lost.flow.mjs";
import { liveFlow } from "./calendar-live.flow.mjs";
import { officeFixture } from "./calendar-office-fixture.mjs";
import { routingFlow } from "./calendar-routing.flow.mjs";
import { checksFlow } from "./calendar-checks.flow.mjs";
import { viewsFlow } from "./calendar-views.flow.mjs";
import { connectionsFlow } from "./calendar-connections.flow.mjs";
import { deadlinesFlow } from "./calendar-deadlines.flow.mjs";
import { windowsFlow } from "./calendar-windows.flow.mjs";
import { pickedFlow } from "./calendar-picked.flow.mjs";
import { websiteFlow } from "./calendar-website.flow.mjs";
import { schedulesFlow } from "./calendar-schedules.flow.mjs";
import { teamsFlow } from "./calendar-teams.flow.mjs";
import { sequencesFlow } from "./calendar-sequences.flow.mjs";
import { gridFlow } from "./calendar-grid.flow.mjs";
import { seatsFlow } from "./calendar-seats.flow.mjs";
import { discoverFlow } from "./calendar-discover.flow.mjs";
import { actionsFlow } from "./calendar-actions.flow.mjs";
import { insightsFlow } from "./calendar-insights.flow.mjs";
import { offerFlow } from "./calendar-offer.flow.mjs";
import { proposalFlow } from "./calendar-proposal.flow.mjs";
import { optimizedFlow } from "./calendar-optimized.flow.mjs";
import { policyFlow } from "./calendar-policy.flow.mjs";
import { templatesFlow } from "./calendar-templates.flow.mjs";
import { fieldsFlow } from "./calendar-fields.flow.mjs";
import { defaultsFlow } from "./calendar-defaults.flow.mjs";
import { doorFlow } from "./calendar-door.flow.mjs";
import { rosterFlow } from "./calendar-roster.flow.mjs";
import { audienceFlow } from "./calendar-audience.flow.mjs";
import { changedFlow } from "./calendar-changed.flow.mjs";
import { closeFlow } from "./calendar-close.flow.mjs";
import { raceFlow } from "./calendar-race.flow.mjs";
import { unicodeFlow } from "./calendar-unicode.flow.mjs";
import { qrFlow } from "./calendar-qr.flow.mjs";
import { photoFlow } from "./calendar-photo.flow.mjs";
import { imagesFlow } from "./calendar-images.flow.mjs";
import { payloadFlow } from "./calendar-payload.flow.mjs";
import { teamViewsFlow } from "./calendar-teamViews.flow.mjs";
import { readerFlow } from "./calendar-reader.flow.mjs";
import { personalFlow } from "./calendar-personal.flow.mjs";
import { previewFlow } from "./calendar-preview.flow.mjs";
import { recoveryFlow } from "./calendar-recovery.flow.mjs";
import { summaryFlow } from "./calendar-summary.flow.mjs";
import { accessFlow } from "./calendar-access.flow.mjs";
import { statusFlow } from "./calendar-status.flow.mjs";

import { agendaFlow } from "./calendar-agenda.flow.mjs";
import { touchFlow } from "./calendar-touch.flow.mjs";
import { snapshotFlow } from "./calendar-snapshot.flow.mjs";
import { reuseFlow } from "./calendar-reuse.flow.mjs";
import { findFlow } from "./calendar-find.flow.mjs";
import { preferencesFlow } from "./calendar-preferences.flow.mjs";
import { setupFlow } from "./calendar-setup.flow.mjs";
import { copiesFlow } from "./calendar-copies.flow.mjs";
import { keyboardFlow } from "./calendar-keyboard.flow.mjs";
import { appearanceFlow } from "./calendar-appearance.flow.mjs";
import { alternativesFlow } from "./calendar-alternatives.flow.mjs";
import { activityFlow } from "./calendar-activity.flow.mjs";
import { guestPreviewFlow } from "./calendar-guestPreview.flow.mjs";
import { draftFlow } from "./calendar-draft.flow.mjs";
import { holdFlow } from "./calendar-hold.flow.mjs";
import { placesFlow } from "./calendar-places.flow.mjs";
import { networkFlow } from "./calendar-network.flow.mjs";
import { descriptionFlow } from "./calendar-description.flow.mjs";
import { replacementFlow } from "./calendar-replacement.flow.mjs";
import { switchFlow } from "./calendar-switch.flow.mjs";
import { overnightFlow } from "./calendar-overnight.flow.mjs";
import { updatesFlow } from "./calendar-updates.flow.mjs";
import { privacyFlow } from "./calendar-privacy.flow.mjs";
import { clocksFlow } from "./calendar-clocks.flow.mjs";
import { workspaceFlow } from "./calendar-workspace.flow.mjs";
import { reviewFlow } from "./calendar-review.flow.mjs";
import { moveLengthFlow } from "./calendar-moveLength.flow.mjs";
import { weekStartFlow } from "./calendar-weekStart.flow.mjs";
import { ownerClockFlow } from "./calendar-ownerClock.flow.mjs";
import { hostReviewFlow } from "./calendar-hostReview.flow.mjs";
import { privateLinksFlow } from "./calendar-privateLinks.flow.mjs";
import { dragFlow } from "./calendar-drag.flow.mjs";
import { weeklyFlow } from "./calendar-weekly.flow.mjs";
import { labelsFlow } from "./calendar-labels.flow.mjs";
import { repeatsFlow } from "./calendar-repeats.flow.mjs";
import { weekPickFlow } from "./calendar-weekPick.flow.mjs";
import { linkPagesFlow } from "./calendar-linkPages.flow.mjs";
import { travelFlow } from "./calendar-travel.flow.mjs";
import { absencesFlow } from "./calendar-absences.flow.mjs";
import { comparisonFlow } from "./calendar-comparison.flow.mjs";
import { assistantFlow } from "./calendar-assistant.flow.mjs";
import { bookingViewsFlow } from "./calendar-bookingViews.flow.mjs";
import { horizonFlow } from "./calendar-horizon.flow.mjs";
const engine = new Map([chromium, webkit, firefox].map((browser) => [browser.name(), browser])).get(
  process.env.CALENDAR_BROWSER ?? "chromium",
);
assert.ok(engine, "Use chromium, webkit or firefox for CALENDAR_BROWSER");
const output = fileURLToPath(new URL("../../../../.guardian/calendar/", import.meta.url));
mkdirSync(output, { recursive: true });
const host = "127.0.0.1";
const socket = createServer().listen(0, host);
await once(socket, "listening");
const port = String(socket.address().port);
await new Promise((resolve) => socket.close(resolve));
const origin = "http://" + host + ":" + port;
const url = origin + "/calendar";
// The fixture owns its scratch database and stops if the runner disappears.
const child = fork(new URL("./calendar-fixture-server.mjs", import.meta.url), {
  cwd: fileURLToPath(new URL("../", import.meta.url)),
  execArgv: [],
  env: {
    NODE_ENV: "production",
    TMPDIR: tmpdir(),
    NITRO_HOST: host,
    NITRO_PORT: port,
    HOST: host,
    PORT: port,
    ANVEIO_CALENDAR_LOCAL_ORIGIN: origin,
    ANVEIO_CALENDAR_ZONE: "America/Los_Angeles",
  },
  stdio: ["ignore", "pipe", "inherit", "ipc"],
});
const exited = once(child, "exit");
const bugs = [];
let browser;
const audit =
  process.env.CALENDAR_A11Y === "1"
    ? (await import("./calendar-a11y.mjs")).auditCalendar(
        output,
        engine.name(),
        process.env.CALENDAR_CASE,
      )
    : null;
const label = (page, name) => page.getByLabel(name, { exact: true });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shot = async (page, name) => {
  await page.screenshot({ path: join(output, name + ".png"), fullPage: true });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    true,
    "Horizontal overflow on " + name,
  );
  if (audit) {
    await audit.inspect(page, name);
    // The parent audit cannot inspect a cross-origin embed. Check every
    // Calendar frame, including the closed popup beside the inline one.
    for (const [index, frame] of page.mainFrame().childFrames().entries()) {
      if (frame.url().startsWith(url + "/"))
        await audit.inspect(frame, name + "-frame-" + (index + 1));
    }
  }
};
// Simulate a lost response after the real loopback server has committed.
// Keep this in the same interception layer as the network allowlist. Two
// independent route handlers can race in WebKit when a request is aborted.
const faults = new WeakMap();
const loads = new WeakMap();
function delayLoad(page, pause) {
  if (pause) loads.set(page.context(), pause);
  else loads.delete(page.context());
}
const drop = (page, path, count, pause) => {
  const results = [];
  faults.set(page.context(), { path, count, results, pause });
  return results;
};
async function visit(
  width,
  height,
  timezoneId,
  colorScheme,
  hasTouch = false,
  locale,
  session = browser,
) {
  const context = await session.newContext({
    viewport: { width, height },
    hasTouch,
    timezoneId,
    ...(locale ? { locale } : {}),
    colorScheme,
    reducedMotion: "reduce",
  });
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      bugs.push("Unexpected external request");
      return route.abort();
    }
    const req = route.request();
    const pause = loads.get(context);
    if (pause) await pause(req);
    if (req.url().includes("/calendar/api/v2/") && req.method() !== "GET") {
      const headers = await req.allHeaders();
      if (headers.origin !== origin) bugs.push("Unexpected API write origin");
      if (headers.referer && headers.referer !== origin + "/")
        bugs.push("Private URL in API referrer");
    }
    const fault = faults.get(context);
    if (fault && fault.path === route.request().url() && fault.count > 0) {
      if (--fault.count === 0) faults.delete(context);
      const response = await route.fetch({ maxRedirects: 0 });
      const key = route.request().headers()["idempotency-key"];
      const body = await response.json();
      fault.results.push({ key, status: response.status(), id: body.data?.id ?? body.data?.uid });
      if (fault.pause) await fault.pause;
      return route.abort("failed");
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (err) => bugs.push(err.message));
  return page;
}
try {
  await Promise.race([
    once(child.stdout, "data"),
    exited.then(() => {
      throw Error("Local server stopped");
    }),
  ]);
  if (process.env.CALENDAR_NATIVE_TOOLS === "1") assert.equal(engine.name(), "chromium");
  browser = await engine.launch({
    headless: true,
    ...(process.env.CALENDAR_NATIVE_TOOLS === "1"
      ? { args: ["--enable-blink-features=WebMCP"] }
      : {}),
  });
  const hostPage = await visit(1440, 900, "America/Los_Angeles", "dark");
  const guest = await visit(390, 844, "America/New_York", "light");
  const other = await visit(1280, 800, "Asia/Kathmandu", "dark");
  // Use a test double so the same public controls are exercised in engines
  // that do not yet expose the native WebMCP surface.
  await guest.addInitScript(() => {
    const tools = new Map();
    Object.defineProperty(document, "modelContext", {
      value: {
        registerTool(tool, { signal }) {
          tools.set(tool.name, tool);
          signal.addEventListener("abort", () => tools.delete(tool.name), { once: true });
        },
      },
    });
    window.calendarTestTools = tools;
    window.readCalendarTool = async (name, input = {}, options) => {
      const result = await tools.get(name).execute(input, options);
      if (result.content.length !== 1 || result.content[0].type !== "text")
        throw new Error("Unexpected tool content");
      return JSON.parse(result.content[0].text);
    };
  });
  // The picker can paint before its effect registers the browser tools.
  // Wait for discovery, never retry a selection or another tool execution.
  const expectGuestTools = () =>
    expect
      .poll(() =>
        guest.evaluate(() =>
          [...window.calendarTestTools.keys()].sort((a, b) => a.localeCompare(b)),
        ),
      )
      .toEqual(["get_event_details", "list_available_times", "select_time"]);
  const fixtures = {
    expectGuestTools,
    visit,
    output,
    hostPage,
    guest,
    other,
    url,
    button,
    label,
    shot,
    drop,
    delayLoad,
  };
  // Preserve the fixture order used by the complete journey. Standalone
  // flows get a new database and cannot depend on an earlier example.
  const flows = {
    personal: personalFlow,
    routing: routingFlow,
    checks: checksFlow,
    views: viewsFlow,
    connections: connectionsFlow,
    deadlines: deadlinesFlow,
    windows: windowsFlow,
    website: websiteFlow,
    schedules: schedulesFlow,
    teams: teamsFlow,
    sequences: sequencesFlow,
    grid: gridFlow,
    seats: seatsFlow,
    discover: discoverFlow,
    actions: actionsFlow,
    insights: insightsFlow,
    offer: offerFlow,
    proposal: proposalFlow,
    optimized: optimizedFlow,
    policy: policyFlow,
    templates: templatesFlow,
    fields: fieldsFlow,
    defaults: defaultsFlow,
    door: doorFlow,
    roster: rosterFlow,
    audience: audienceFlow,
    images: imagesFlow,
    payload: payloadFlow,
    teamViews: teamViewsFlow,
    reader: readerFlow,
    preview: previewFlow,
    recovery: recoveryFlow,
    summary: summaryFlow,
    access: accessFlow,
    status: statusFlow,
    lost: lostFlow,
    live: liveFlow,
    agenda: agendaFlow,
    touch: touchFlow,
    snapshot: snapshotFlow,
    reuse: reuseFlow,
    find: findFlow,
    preferences: preferencesFlow,
    copies: copiesFlow,
    keyboard: keyboardFlow,
    activity: activityFlow,
    guestPreview: guestPreviewFlow,
    draft: draftFlow,
    hold: holdFlow,
    places: placesFlow,
    network: networkFlow,
    description: descriptionFlow,
    replacement: replacementFlow,
    switch: switchFlow,
    overnight: overnightFlow,
    updates: updatesFlow,
    privacy: privacyFlow,
    clocks: clocksFlow,
    workspace: workspaceFlow,
    review: reviewFlow,
    moveLength: moveLengthFlow,
    weekStart: weekStartFlow,
    ownerClock: ownerClockFlow,
    hostReview: hostReviewFlow,
    privateLinks: privateLinksFlow,
    drag: dragFlow,
    weekly: weeklyFlow,
    labels: labelsFlow,
    repeats: repeatsFlow,
    weekPick: weekPickFlow,
    linkPages: linkPagesFlow,
    travel: travelFlow,
    absences: absencesFlow,
    comparison: comparisonFlow,
    assistant: assistantFlow,
    horizon: horizonFlow,
    picked: pickedFlow,
    setup: setupFlow,
    bookingViews: bookingViewsFlow,
    alternatives: alternativesFlow,
    appearance: appearanceFlow,
    photo: photoFlow,
    race: raceFlow,
    close: closeFlow,
    changed: changedFlow,
    qr: qrFlow,
    unicode: unicodeFlow,
  };
  if (process.env.CALENDAR_CASE === "contract") {
    const { exerciseContract } = await import("./calendar-contract.mjs");
    const monday = new Date();
    monday.setUTCDate(monday.getUTCDate() + 7 + ((8 - monday.getUTCDay()) % 7));
    monday.setUTCHours(16, 0, 0, 0);
    const tested = await exerciseContract((path, method, body, headers) => {
      const address = new URL(url + "/api/v2/" + path.replace(/^!/, ""));
      assert.equal(address.origin, origin);
      return fetch(address, {
        method,
        redirect: "error",
        headers: {
          "content-type": "application/json",
          origin,
          ...headers,
          ...(path.startsWith("!") ? { "x-anveio-workspace": "local" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    }, monday.toISOString());
    console.log("Validated " + tested + " personal API operations on a fresh loopback server.");
  } else if (process.env.CALENDAR_CASE) {
    const key = process.env.CALENDAR_CASE;
    assert.ok(Object.hasOwn(flows, key), "Unknown test group");
    await officeFixture(fixtures, key);
    await flows[key](fixtures);
  } else {
    await personalFlow(fixtures);
    await hostPage.goto(url + "/workflows");
    await button(hostPage, "New workflow").click();
    await label(hostPage, "Workflow name").fill("Ahead of our meeting");
    await hostPage.getByRole("combobox", { name: "Trigger", exact: true }).selectOption("newEvent");
    await label(hostPage, "Subject").fill("Booked · {{title}}");
    await shot(hostPage, "workflow");
    await button(hostPage, "Save workflow").click();
    await expect(hostPage.getByText("Ahead of our meeting", { exact: true })).toBeVisible();
    await button(hostPage, "Webhooks").click();
    await button(hostPage, "New webhook").click();
    await label(hostPage, "Subscriber URL").fill("https://preview.example.test/events");
    await button(hostPage, "Save webhook").click();
    await expect(
      hostPage.getByText("https://preview.example.test/events", { exact: true }),
    ).toBeVisible();
    await hostPage.goto(url);
    await label(hostPage, "Meeting title").fill("Project review");
    await label(hostPage, "Organizer").fill("Alex Parker");
    await button(hostPage, "9:00am").click();
    await button(hostPage, "10:30am").click();
    await label(hostPage, "Custom time").fill("14:15");
    await button(hostPage, "Add custom time").click();
    await expect(button(hostPage, "11:00am")).toBeDisabled();
    await shot(hostPage, "host");
    await button(hostPage, "Create link").click();
    const link = await label(hostPage, "Invitation link").inputValue();
    assert.ok(link.startsWith(url + "/i/"));
    await shot(hostPage, "created");
    await Promise.all([guest.goto(link), other.goto(link)]);
    await expect(guest.getByText("12:00pm", { exact: true })).toBeVisible();
    await expect(other.locator(".av-slot")).toHaveCount(3);
    await shot(other, "invite");
    await shot(guest, "phone");
    await expectGuestTools();
    const webTools = await guest.evaluate(async () => {
      const tools = window.calendarTestTools;
      const info = await window.readCalendarTool("get_event_details");
      const list = await window.readCalendarTool("list_available_times");
      return { info, list, names: [...tools.keys()].sort((a, b) => a.localeCompare(b)) };
    });
    assert.equal(webTools.info.title, "Project review");
    assert.equal(webTools.list.dates.flatMap((d) => d.times).length, 3);
    assert.deepEqual(webTools.names, ["get_event_details", "list_available_times", "select_time"]);
    const selected = await guest.evaluate(
      async (time) => window.readCalendarTool("select_time", { time }),
      webTools.list.dates[0].times[0],
    );
    assert.equal(selected.confirmationRequired, true);
    await expect(label(guest, "Your name *")).toBeVisible();
    await label(guest, "Your name *").fill("Do not persist");
    await guest.reload();
    await expect(label(guest, "Your name *")).toHaveValue("");
    await expect(guest.getByText(/Held for/)).toBeVisible();
    await button(guest, "Back").click();
    await expect(guest.locator(".av-slot")).toHaveCount(3);
    await guest.locator(".av-slot").first().click();
    await label(guest, "Your name *").fill("Test Guest");
    await label(guest, "Email address *").fill("guest@example.test");
    await label(guest, "Additional notes").fill("Bring the brief");
    await button(guest, "Add guests").click();
    await label(guest, "Guest 1 email").fill("partner@example.test");
    await shot(guest, "form");
    await button(guest, "Confirm").click();
    await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    assert.ok(guest.url().startsWith(url + "/booking#"));
    await shot(guest, "receipt");
    await hostPage.goto(url + "/workflows");
    await button(hostPage, "Local outbox").click();
    await expect(hostPage.getByText("BOOKING_CREATED", { exact: true })).toBeVisible();
    await hostPage.getByText("Booked · Project review", { exact: true }).click();
    await expect(hostPage.getByRole("dialog")).toContainText("Hi Test Guest");
    await shot(hostPage, "outbox");
    await hostPage.goto(url + "/contacts");
    await button(hostPage, "Suggested").click();
    await button(hostPage, "Save contact").click();
    await label(hostPage, "Private note").fill("First meeting");
    await button(hostPage.getByRole("dialog"), "Save contact").click();
    await expect(hostPage.getByRole("dialog")).toHaveCount(0);
    await button(hostPage, "Saved").click();
    await button(hostPage, "Details").click();
    await expect(hostPage.getByRole("dialog")).toContainText("Project review");
    await shot(hostPage, "contact");
    await other.reload();
    await expect(other.getByRole("alert")).toContainText("already been accepted");
    await hostPage.goto(url + "/bookings");
    await hostPage.getByText(/Project review · Test Guest/).click();
    await expect(hostPage.getByRole("dialog")).toContainText("partner@example.test");
    await label(hostPage, "Private note").fill("Only the organizer can see this.");
    await button(hostPage, "Save note").click();
    await expect(button(hostPage, "Save note")).toHaveCount(0);
    await shot(hostPage, "detail");
    await guest.reload();
    await button(guest, "Reschedule").click();
    await guest.locator(".av-slot").first().click();
    await button(guest, "Confirm change").click();
    await expect(guest.getByText(/1:30pm/)).toBeVisible();
    await button(guest, "Cancel booking").click();
    await button(guest, "Yes, cancel").click();
    await expect(guest.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
    await guest.goto(link);
    await expect(guest.getByRole("alert")).toContainText("already been accepted");
    await guest.goto(url);
    await expect(button(guest, "Create link")).toBeVisible();
    await shot(guest, "mobile-host");
    await hostPage.goto(url + "/links");
    await button(hostPage, "New link").click();
    await label(hostPage, "Title").fill("Office hours");
    await expect(label(hostPage, "URL")).toHaveValue("office-hours");
    await shot(hostPage, "new-link");
    await button(hostPage, "Continue").click();
    await button(hostPage, "Confirmation").click();
    await hostPage.getByRole("switch", { name: /Require approval/ }).click();
    await button(hostPage, "Booking form").click();
    await button(hostPage, "Add question").click();
    await label(hostPage, "Question").fill("What do you need help with?");
    await hostPage.getByRole("switch", { name: "Required" }).click();
    await shot(hostPage, "new-question");
    await button(hostPage, "Save question").click();
    await shot(hostPage, "editor");
    await button(hostPage, "Create link").click();
    await expect(hostPage.getByRole("link", { name: "Office hours", exact: true })).toBeVisible();
    await shot(hostPage, "links");
    await other.goto(url + "/p/anveio");
    await other.getByText("Office hours", { exact: true }).click();
    await expect(other.locator(".av-slot").first()).toBeVisible();
    await shot(other, "monthly");
    await other.locator('button[title="week"]').click();
    await expect(other.locator(".av-columns.week")).toBeVisible();
    await expect(other.locator(".av-columns.week h3").first()).toHaveCSS("position", "sticky");
    await shot(other, "week");
    await other.locator('button[title="column"]').click();
    await shot(other, "columns");
    await other.locator('button[title="month"]').click();
    await button(other, "24h").click();
    await other.locator(".av-slot").first().click();
    await label(other, "Your name *").fill("Second Guest");
    await label(other, "Email address *").fill("second@example.test");
    await label(other, "What do you need help with? *").fill("A scheduler");
    await shot(other, "guest-desktop");
    await button(other, "Request booking").click();
    await expect(other.getByText("Your request is pending")).toBeVisible();
    await hostPage.goto(url + "/bookings");
    await hostPage.getByText(/Office hours · Second Guest/).click();
    await button(hostPage, "Confirm").click();
    await expect(button(hostPage, "Confirm")).toHaveCount(0);
    await other.reload();
    await expect(other.getByText("You’re booked")).toBeVisible();
    for (const [name, title] of [
      ["home", "Home"],
      ["links", "Links"],
      ["events", "Events"],
      ["availability", "Availability"],
      ["teams", "Teams"],
      ["contacts", "Contacts"],
      ["routing", "Routing"],
      ["workflows", "Workflows"],
      ["insights", "Insights"],
      ["settings", "Settings"],
    ]) {
      await guest.goto(url + "/" + name);
      await expect(guest.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await shot(guest, "phone-" + name);
    }
    await hostPage.goto(url + "/availability");
    await button(hostPage, "Add override").click();
    await hostPage.getByRole("dialog").locator(".av-grid button:enabled").first().click();
    await hostPage.getByRole("checkbox", { name: "Unavailable", exact: true }).check();
    await button(hostPage, "Apply override").click();
    await button(hostPage, "Save schedule").click();
    await expect(button(hostPage, "Saved")).toBeVisible();
    await shot(hostPage, "schedule");
    await hostPage.goto(url + "/events");
    await button(hostPage, "New event").click();
    await label(hostPage, "Event title").fill("Open studio");
    await label(hostPage, "About the event").fill(
      "Meet the design team, share your work and bring a question for the panel.",
    );
    await label(hostPage, "Location").fill("North studio");
    await label(hostPage, "Capacity").fill("1");
    await hostPage.getByRole("switch", { name: "Waitlist", exact: true }).check();
    await button(hostPage, "Save draft").click();
    await button(hostPage, "Open registration").click();
    await expect(button(hostPage, "Copy event link")).toBeVisible();
    const pageURL = url + "/e/open-studio";
    await other.goto(pageURL);
    await expect(button(other, "Register")).toBeVisible();
    await shot(other, "event-landing");
    const register = async (page, name, email, cta) => {
      await button(page, cta).click();
      const dialog = page.getByRole("dialog");
      await label(dialog, "Your name").fill(name);
      await label(dialog, "Email address").fill(email);
      await button(dialog, cta === "Register" ? "Confirm registration" : cta).click();
      await page.waitForURL(url + "/rsvp#*");
    };
    await register(other, "First guest", "first@example.test", "Register");
    await expect(other.getByText("You’re going")).toBeVisible();
    await guest.goto(pageURL);
    await expect(button(guest, "Join waitlist")).toBeVisible();
    await shot(guest, "event-mobile");
    await register(guest, "Next guest", "next@example.test", "Join waitlist");
    await expect(guest.getByText(/Position 1/)).toBeVisible();
    await button(other, "Cancel registration").click();
    await button(other, "Yes, release my place").click();
    await expect(other.getByText("Registration cancelled")).toBeVisible();
    await button(guest, "Check status").click();
    await expect(button(guest, "Confirm your spot")).toBeVisible();
    await shot(guest, "offered-seat");
    await button(guest, "Confirm your spot").click();
    await expect(guest.getByText("You’re going")).toBeVisible();
    await button(hostPage, "Refresh guests").click();
    await button(hostPage, "Check in").click();
    await expect(button(hostPage, "Undo check-in")).toBeVisible();
    await shot(hostPage, "event-host");
    for (const [key, run] of Object.entries(flows)) {
      if (key !== "personal") await run(fixtures);
    }
    console.log(
      "Passed organizer, mobile guest, multi-zone one-off, private receipt, stale link, reschedule/cancel, reusable link, approval, public profile, layouts, availability, contacts, workflow previews, event registration, waitlist handoff and check-in.",
    );
  }
  assert.deepEqual(bugs, []);
  audit?.finish();
} catch (err) {
  console.error(bugs);
  for (const [i, ctx] of (browser?.contexts() ?? []).entries()) {
    const page = ctx.pages()[0];
    if (!page) continue;
    console.error(
      "Context",
      i,
      (
        await page
          .locator("body")
          .innerText({ timeout: 2000 })
          .catch(() => "No body available")
      ).slice(-550),
    );
    await page
      .screenshot({ path: join(output, "error-" + i + ".png"), fullPage: true, timeout: 3000 })
      .catch(() => {});
  }
  throw err;
} finally {
  try {
    await browser?.close();
  } finally {
    if (child.connected) child.disconnect();
    await exited;
  }
}
