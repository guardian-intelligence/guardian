import { expect } from "@playwright/test";
export async function networkFlow({ hostPage, url, visit, drop, button, label, shot }) {
  const api = url + "/api/v2/",
    headers = { "x-anveio-workspace": "local" };
  const start = new Date(Date.now() + 815 * 86400000);
  start.setUTCHours(5, 34, 0, 0);
  const next = new Date(+start + 42 * 60000).toISOString();
  const created = await hostPage.request.post(api + "invites", {
    headers,
    data: {
      title: "One save over a slow connection",
      timeZone: "UTC",
      lengthInMinutes: 23,
      options: [start.toISOString(), next],
    },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  const phone = await visit(375, 720, "America/New_York", "light", true);
  const attempts = new Map();
  phone.on("request", (request) => {
    if (request.method() !== "POST") return;
    const history = attempts.get(request.url()) ?? [];
    history.push(request.headers()["idempotency-key"]);
    attempts.set(request.url(), history);
  });
  async function stall(path, act, ready) {
    const gate = Promise.withResolvers();
    const pending = drop(phone, path, 1, gate.promise);
    try {
      await act();
      await expect.poll(() => pending.length).toBe(1);
      expect(pending[0].status).toBe(201);
      expect(pending[0].key).toBeTruthy();
      expect(attempts.get(path)).toEqual([pending[0].key]);
      // Commit was real. Only the guest's clock moves past the response deadline.
      await phone.clock.fastForward(21000);
      await expect(ready).toBeVisible();
      expect(attempts.get(path)).toEqual([pending[0].key, pending[0].key]);
      return pending[0].id;
    } finally {
      gate.resolve();
    }
  }
  try {
    await phone.clock.install();
    await phone.goto(url + "/i/" + id);
    const name = label(phone, "Your name *");
    const reservation = await stall(
      api + "slots/reservations",
      () => phone.locator(".av-slot").first().tap(),
      name,
    );
    expect(await phone.evaluate(() => JSON.stringify(sessionStorage))).toContain(reservation);
    await name.fill("Jamie");
    await label(phone, "Email address *").fill("jamie@example.test");
    const booked = phone.getByRole("heading", { name: "You’re booked" });
    const uid = await stall(api + "bookings", () => button(phone, "Confirm").tap(), booked);
    const rows = await (
      await hostPage.request.get(api + "bookings?eventTypeId=" + id, { headers })
    ).json();
    expect(rows.data).toHaveLength(1);
    expect(rows.data[0].uid).toBe(uid);
    expect(rows.data[0].start).toBe(start.toISOString());
    expect(await phone.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(
      /Jamie|example\.test/,
    );
    await phone.reload();
    await expect(booked).toBeVisible();
    await shot(phone, "slow-connection");
    const base = api + "bookings/" + uid;
    const saved = async () => (await (await hostPage.request.get(base, { headers })).json()).data;
    const receipt = phone.url();
    drop(phone, api + "guest", 1);
    await phone.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(phone.getByRole("alert")).toContainText("out of date");
    await expect(booked).toBeVisible();
    await button(phone, "Check again").tap();
    await expect(phone.getByRole("alert")).toHaveCount(0);
    await button(phone, "Reschedule").tap();
    await phone.locator(".av-slot").tap();
    const move = api + "guest/reschedule",
      cancel = api + "guest/cancel";
    const lost = drop(phone, move, 1);
    await button(phone, "Confirm change").tap();
    await expect(
      phone
        .getByRole("status")
        .filter({ hasText: /checked your booking|changed while you were editing/ }),
    ).toContainText("checked your booking");
    expect(lost).toHaveLength(1);
    expect(attempts.get(move)).toHaveLength(1);
    expect((await saved()).start).toBe(next);
    expect(phone.url()).toBe(receipt);
    await button(phone, "Cancel booking").tap();
    // Another tab saved an edit before the guest submitted the dialog.
    const edit = await hostPage.request.patch(base + "/location", {
      headers,
      data: { location: "Updated studio" },
    });
    expect(edit.ok()).toBe(true);
    await button(phone, "Yes, cancel").tap();
    await expect(
      phone
        .getByRole("status")
        .filter({ hasText: /checked your booking|changed while you were editing/ }),
    ).toContainText("changed while you were editing");
    await expect(phone.locator("main")).toContainText("Updated studio");
    expect((await saved()).status).toBe("accepted");
    expect(attempts.get(cancel)).toHaveLength(1);
    await shot(phone, "stale-receipt");
    await button(phone, "Cancel booking").tap();
    const missing = drop(phone, cancel, 1);
    await button(phone, "Yes, cancel").tap();
    await expect(phone.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
    await expect(
      phone
        .getByRole("status")
        .filter({ hasText: /checked your booking|changed while you were editing/ }),
    ).toContainText("checked your booking");
    expect(attempts.get(cancel)).toHaveLength(2);
    expect(missing).toHaveLength(1);
    expect((await saved()).status).toBe("cancelled");
    // Moving one occurrence must preserve the private fragment and links
    // for all the others. Use starts returned by the test schedule.
    const group = await hostPage.request.post(api + "event-types", {
      headers,
      data: {
        title: "Weekly for receipt test",
        slug: "recover-my-series",
        lengthInMinutes: 25,
        recurrence: { frequency: "weekly", occurrences: 2 },
      },
    });
    expect(group.ok()).toBe(true);
    const series = (await group.json()).data;
    const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const dates = await hostPage.request.get(
      api + "slots?format=range&start=" + day(16) + "&end=" + day(23) + "&eventTypeId=" + series.id,
    );
    expect(dates.ok()).toBe(true);
    const choices = Object.values((await dates.json()).data).flat();
    expect(choices.length).toBeGreaterThan(1);
    const both = await hostPage.request.post(api + "bookings", {
      data: {
        eventTypeId: series.id,
        start: choices[0].start,
        attendee: { name: "Sasha", email: "sasha@example.test", timeZone: "UTC" },
      },
    });
    expect(both.status()).toBe(201);
    const meetings = (await both.json()).data;
    expect(meetings).toHaveLength(2);
    const groupURL = url + "/booking#" + meetings.map((r) => r.receiptId).join(",");
    await phone.goto(groupURL);
    const second = phone
      .getByRole("region", { name: "Meetings in this series" })
      .getByRole("listitem")
      .nth(1)
      .getByRole("link");
    await expect(second).toContainText("UTC");
    await button(phone, "Reschedule").tap();
    await phone.locator(".av-slot").first().tap();
    await button(phone, "Confirm change").tap();
    await expect(booked).toBeVisible();
    await expect(second).toHaveAttribute("href", "/calendar/booking#" + meetings[1].receiptId);
    expect(phone.url()).toBe(groupURL);
    const updated = (
      await (await hostPage.request.get(api + "bookings/" + meetings[0].uid, { headers })).json()
    ).data;
    expect(updated.start).not.toBe(meetings[0].start);
    console.log(
      "Passed stalled saves, offline receipt, stale cancellation, read-only recovery of lost move and cancellation, and series links.",
    );
  } finally {
    await phone.context().close();
  }
}
