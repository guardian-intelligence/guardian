import { expect } from "@playwright/test";
export async function dragFlow({ hostPage, visit, url, button, label, drop, shot }) {
  const page = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const call = async (path, data) => {
    const r = data
      ? await page.request.post(api + path, { headers, data })
      : await page.request.get(api + path, { headers });
    const json = await r.json();
    expect(r.ok(), JSON.stringify(json)).toBeTruthy();
    return json.data;
  };
  const day = new Date(Date.now() + 205 * 86400000);
  while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  const next = new Date(day.getTime() + 86400000).toISOString().slice(0, 10);
  const start = (hh, d = date) => d + "T" + hh + ":00:00.000Z";
  const e = await call("event-types", {
    title: "Design review",
    slug: "design-review-drag",
    lengthInMinutes: 30,
    slotInterval: 15,
    from: date,
    to: next,
    windowDays: 255,
    scheduleId: (await call("schedules", { name: "Design hours", timeZone: "UTC" })).id,
  });
  const attendee = { name: "Harper", email: "harper@example.test", timeZone: "Asia/Tokyo" };
  const meeting = await call("bookings", { eventTypeId: e.id, start: start(12), attendee });
  const current = () => call("bookings/" + meeting.uid);
  await call("busy", { title: "Client call", start: start(13), end: start(14) });
  const a = await call("invites", {
    title: "Portfolio chat",
    timeZone: "UTC",
    lengthInMinutes: 30,
    options: [start(16), start(17)],
  });
  const once = await call("bookings", {
    eventTypeId: a.id,
    start: start(16),
    attendee: { ...attendee, name: "Max", email: "max@example.test" },
  });
  const timeline = url + "/bookings?view=calendar&span=Week&date=" + date;
  const row = (p = page, title = "Design review") =>
    p.locator("button.av-planned").filter({ hasText: title });
  const review = page.getByRole("dialog", { name: "Review move" });
  const calendarDate = (d) => page.locator('[data-grid-day="' + d + '"]');
  const source = row();
  const destination = page.locator(".av-destination");
  await page.goto(timeline);
  await expect(page.locator("button[data-busy]").filter({ hasText: "Client call" })).toBeVisible();
  await expect(source).toBeInViewport();
  await expect(source).toHaveAttribute("data-movable", "true");
  await expect(page.locator("button[data-busy][data-movable]")).toHaveCount(0);
  async function drag(by, l = source, days = 0) {
    const box = await l.boundingBox();
    const col = await calendarDate(date).boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + days * col.width, y + (by * col.height) / 1440, { steps: 8 });
  }
  await drag(60);
  await expect(destination).toHaveCount(1);
  await page.mouse.up();
  await expect(review.getByText("A blocked time overlaps this meeting")).toBeVisible();
  await expect(button(review, "Confirm move")).toBeDisabled();
  await button(review, "Close").click();
  await drag(120);
  await expect(destination).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(destination).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await drag(30);
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Meeting unchanged/)).toBeVisible();
  await source.click();
  await expect(page.getByRole("dialog")).toContainText("Harper");
  await button(page.getByRole("dialog"), "Close").click();
  await source.press("Shift+ArrowDown");
  await expect(review).toContainText("For Harper");
  await expect(button(review, "Confirm move")).toBeEnabled();
  await page.keyboard.press("Escape");
  await drag(120, source, 1);
  await expect(calendarDate(next).locator(".av-destination")).toBeVisible();
  await shot(page, "drag-week");
  await page.mouse.up();
  await expect(review).toContainText("For Harper");
  await expect(label(review, "Date")).toHaveValue(next);
  await expect(button(review, "Confirm move")).toBeEnabled();
  await shot(page, "drag-review");
  expect((await current()).start).toBe(start(12));
  const lost = drop(page, api + "bookings/with-host/owner/" + meeting.uid + "/reschedule", 1);
  await button(review, "Confirm move").click();
  await expect(review).toHaveCount(0);
  expect(lost[0]).toMatchObject({ status: 201, id: meeting.uid });
  expect(await current()).toMatchObject({ start: start(14, next), version: meeting.version + 1 });
  await expect(calendarDate(next).getByText(/Design review/)).toBeVisible();
  await expect(page.getByText(/Moved Design review/)).toBeVisible();
  await button(page.locator(".av-confirmed-move"), "Dismiss").click();
  const one = row(page, "Portfolio chat");
  await drag(-60, one);
  await expect(destination).toHaveCount(0);
  await expect(page.locator(".av-drop-guide")).toHaveCount(1);
  await page.mouse.up();
  await expect(page.getByText(/Choose a highlighted time/)).toBeVisible();
  await drag(60, one);
  await expect(destination).toHaveCount(1);
  await page.mouse.up();
  await expect(review.getByRole("combobox", { name: "Offered time" })).toHaveValue(start(17));
  await expect(button(review, "Confirm move")).toBeEnabled();
  await button(review, "Confirm move").click();
  await expect(review).toHaveCount(0);
  expect((await call("bookings/" + once.uid)).start).toBe(start(17));
  const phone = await visit(390, 844, "America/Los_Angeles", "light", true);
  try {
    await phone.goto(timeline.replace("Week", "Day").replace(date, next));
    await expect(row(phone)).toBeInViewport();
    await row(phone).tap();
    await expect(button(phone.getByRole("dialog"), "Reschedule")).toBeVisible();
    await button(phone.getByRole("dialog"), "Close").tap();
    if (phone.context().browser().browserType().name() === "chromium") {
      // Exercise the touch event path, including native pointer capture.
      const c = await phone.context().newCDPSession(phone);
      const grip = await row(phone).locator("[data-move-handle]").boundingBox();
      const h = (await phone.locator("[data-grid-day]").boundingBox()).height;
      const send = (type, delta) =>
        c.send("Input.dispatchTouchEvent", {
          type,
          touchPoints:
            type === "touchEnd"
              ? []
              : [{ x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 + delta, id: 1 }],
        });
      await send("touchStart", 0);
      await send("touchMove", h / 48);
      await send("touchMove", h / 24);
      await expect(phone.locator(".av-destination")).toHaveCount(1);
      await send("touchEnd", 0);
      await expect(
        button(phone.getByRole("dialog", { name: "Review move" }), "Confirm move"),
      ).toBeEnabled();
      await button(phone.getByRole("dialog"), "Close").tap();
      await c.detach();
    }
    await row(phone).press("Shift+ArrowDown");
    await expect(button(phone.getByRole("dialog"), "Confirm move")).toBeEnabled();
    await shot(phone, "drag-mobile");
    await button(phone.getByRole("dialog"), "Close").tap();
    expect((await current()).start).toBe(start(14, next));
  } finally {
    await phone.context().close();
  }
  console.log(
    "Passed mouse, keyboard, dismissal, protected busy time, cross-day move after a lost response, exact choices and touch fallback.",
  );
}
