import { expect } from "@playwright/test";
export async function holdFlow({ hostPage, url, button, label, shot, drop, visit }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const options = new Date(Date.now() + 244 * 86400000);
  options.setUTCHours(14, 41, 0, 0);
  const starts = [0, 90].map((m) => new Date(+options + m * 60000).toISOString());
  const make = await hostPage.request.post(api + "invites", {
    headers,
    data: {
      title: "Hold recovery on a phone",
      options: starts,
      lengthInMinutes: 25,
      location: "Hold room",
      hideLocation: true,
    },
  });
  expect(make.status()).toBe(201);
  const id = (await make.json()).data.id;
  const address = url + "/i/" + id;
  const path = api + "slots/reservations";
  const lookup = path + "?reference=" + id;
  const phone = await visit(320, 690, "Europe/Dublin", "light", true);
  const read = () =>
    phone.evaluate(() => JSON.stringify([sessionStorage, localStorage, location.href]));
  const name = label(phone, "Your name *"),
    email = label(phone, "Email address *"),
    note = phone.getByRole("textbox", { name: "Additional notes", exact: true });
  const slots = phone.locator(".av-slot");
  const confirm = button(phone, "Confirm");
  const times = button(phone, "Check time again");
  const started = [];
  phone.on("request", (r) => {
    if (r.url() === path && r.method() === "POST") started.push(r.headers()["idempotency-key"]);
  });
  try {
    const ahead = Date.now() + 4 * 3600000;
    await phone.clock.setFixedTime(new Date(ahead));
    await phone.goto(address);
    await expect(slots).toHaveCount(2);
    const lost = drop(phone, path, 2);
    await phone.route(lookup, (route) => route.abort("failed"), { times: 1 });
    await slots.first().tap();
    await expect(button(phone, "Check hold")).toBeVisible();
    expect(lost).toHaveLength(2);
    expect(lost[0]).toEqual(lost[1]);
    expect(lost[0].status).toBe(201);
    expect(lost[0].key).toBeTruthy();
    expect(await read()).toContain(lost[0].key);
    expect(await read()).not.toContain(lost[0].id);
    await shot(phone, "hold-interrupted");
    await phone.reload();
    await expect(name).toBeVisible();
    await expect(phone.getByRole("timer")).toHaveText(/Held for [45]:/);
    expect(started).toEqual([lost[0].key, lost[0].key]);
    expect(await read()).not.toContain(lost[0].key);
    await name.fill("Taylor");
    await email.fill("taylor@example.test");
    await note.fill("Memory only");
    await button(phone, "Add guests").tap();
    await label(phone, "Guest 1 email").fill("river@example.test");
    const noPII = async () => expect(await read()).not.toMatch(/Taylor|example.test|Memory only/);
    await noPII();
    await expect(confirm).toBeEnabled();
    await phone.clock.setFixedTime(new Date(ahead + 360000));
    await expect(confirm).toBeDisabled();
    await times.tap();
    await expect(confirm).toBeEnabled();
    expect(started).toHaveLength(2);
    await shot(phone, "hold-active");
    // The server releases the hold, but the DELETE response never arrives.
    const release = drop(phone, path + "/" + lost[0].id, 1);
    await button(phone, "Back").tap();
    await expect(phone.getByRole("alert")).toContainText("release this time");
    expect(release[0].status).toBe(200);
    await expect(name).toHaveValue("Taylor");
    const refresh = drop(phone, api + "i/" + id, 1);
    await button(phone, "Back").tap();
    await expect(button(phone, "Reload times")).toBeVisible();
    expect(refresh[0].status).toBe(200);
    await button(phone, "Reload times").tap();
    await expect(slots).toHaveCount(2);
    await expect(button(phone, "Clear answers")).toBeVisible();
    await expect(phone.locator("body")).not.toContainText("Taylor");
    await noPII();
    await shot(phone, "hold-choose-again");
    const reserved = phone.waitForResponse(
      (r) => r.url() === path && r.request().method() === "POST",
    );
    await slots.last().tap();
    await expect(name).toHaveValue("Taylor");
    await expect(email).toHaveValue("taylor@example.test");
    await expect(note).toHaveValue("Memory only");
    await expect(label(phone, "Guest 1 email")).toHaveValue("river@example.test");
    await button(phone, "Add a list").tap();
    const bulk = phone.getByRole("textbox", { name: "Guest emails" });
    await bulk.fill("river@example.test, forest@example.test");
    const hold = (await (await reserved).json()).data;
    expect(hold.start).toBe(starts[1]);
    expect((await hostPage.request.delete(path + "/" + hold.uid)).ok()).toBe(true);
    await confirm.tap();
    await expect(times).toBeVisible();
    await expect(confirm).toBeDisabled();
    await shot(phone, "hold-recheck");
    await times.tap();
    await expect(confirm).toBeEnabled();
    await expect(name).toHaveValue("Taylor");
    await noPII();
    await button(phone, "Back").tap();
    await slots.first().tap();
    await expect(bulk).toHaveValue("river@example.test, forest@example.test");
    await button(phone, "Back").tap();
    await button(phone, "Clear answers").tap();
    await slots.first().tap();
    await expect(name).toHaveValue("");
    await expect(email).toHaveValue("");
    await expect(note).toHaveValue("");
    await expect(label(phone, "Guest 1 email")).toHaveCount(0);
    await name.fill("Robin");
    await email.fill("robin@example.test");
    await confirm.tap();
    await expect(phone.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    await noPII();
    const rows = await (
      await hostPage.request.get(api + "bookings?eventTypeId=" + id, { headers })
    ).json();
    expect(rows.data).toHaveLength(1);
    expect(rows.data[0].attendee.name).toBe("Robin");
    expect(rows.data[0].notes).toBe("");
    expect(rows.data[0].guests).toEqual([]);
    expect(rows.data[0].start).toBe(starts[0]);
    console.log(
      "Passed lost hold and release responses, reload, skewed clock, expired hold, changing times, clearing answers and one confirmed booking.",
    );
  } finally {
    await phone.context().close();
  }
}
