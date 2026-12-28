import { expect } from "@playwright/test";
export async function replacementFlow({ hostPage, guest, url, button, label, shot, visit, drop }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  async function call(path, data) {
    const response =
      data === undefined
        ? await hostPage.request.get(api + path, { headers })
        : await hostPage.request.post(api + path, { headers, data });
    const value = await response.json();
    expect(response.ok(), JSON.stringify(value)).toBe(true);
    return value.data;
  }
  const zone = (await call("workspace")).profile.timeZone;
  const dateIn = (t) =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(t);
  const timeIn = (t) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(t);
  const start = new Date(Date.now() + 944 * 86400000);
  start.setUTCHours(18, 17, 0, 0);
  const times = [1, 2, 3, 4].map((n) => new Date(+start + n * 86400000));
  const title = "A new time for the walkthrough";
  const offer = await call("invites", {
    title,
    timeZone: zone,
    lengthInMinutes: 22,
    options: [start.toISOString()],
  });
  const b = await call("bookings", {
    eventTypeId: offer.id,
    start: start.toISOString(),
    attendee: { name: "Rae", email: "rae@example.test", timeZone: "Asia/Kathmandu" },
  });
  const path = "bookings/" + b.uid;
  const page = url + "/bookings?uid=" + b.uid;
  const phone = await visit(320, 745, "America/Los_Angeles", "light", true);
  try {
    await phone.goto(page);
    const dialog = phone.getByRole("dialog");
    const ask = () => button(dialog, "Request reschedule").click();
    await ask();
    const save = button(dialog, "Release time and prepare request");
    const date = label(dialog, "New date"),
      time = label(dialog, "New start");
    const select = async (t) => {
      await date.fill(dateIn(t));
      await time.fill(timeIn(t));
    };
    await expect(save).toBeDisabled();
    await select(start);
    await expect(dialog.getByText("This is the original time.")).toBeVisible();
    await expect(button(dialog, "Add time")).toBeDisabled();
    await button(dialog, "Back").click();
    expect((await call(path)).status).toBe("accepted");
    await ask();
    await select(times[0]);
    await button(dialog, "Add time").click();
    await expect(dialog.getByText(/For Rae/)).toContainText(/GMT|\+05|NPT/);
    await expect(save).toBeEnabled();
    await button(dialog, "Add a time").click();
    await select(times[0]);
    await expect(dialog.getByText("Already selected")).toBeVisible();
    await select(times[2]);
    await button(dialog, "Add time").click();
    await button(dialog, "Add a time").click();
    await select(times[1]);
    await button(dialog, "Add time").click();
    await expect(button(dialog, "Add a time")).toHaveCount(0);
    await button(dialog, "Remove option 3").click();
    await label(dialog, "Message for the attendee").fill(
      "The walkthrough moved to a different day.",
    );
    await expect(save).toBeEnabled();
    await shot(phone, "replacement-phone");
    const block = await call("invites", {
      title: "Already committed",
      timeZone: zone,
      lengthInMinutes: 22,
      options: [times[0].toISOString()],
    });
    await save.click();
    await expect(dialog.getByRole("alert")).toContainText(/unavailable|option|held|invite/i);
    expect((await call(path)).status).toBe("accepted");
    await button(dialog, "Remove option 1").click();
    await button(dialog, "Add a time").click();
    await select(times[3]);
    await button(dialog, "Add time").click();
    const lost = drop(phone, api + path + "/request-reschedule", 1);
    await save.click();
    const message = label(dialog, "Reschedule message");
    await expect(message).toBeVisible({ timeout: 20000 });
    expect(lost).toHaveLength(1);
    const text = await message.inputValue();
    expect(text).toContain("Options in Asia/Kathmandu");
    expect(text.split("\n").filter((x) => x.startsWith("•"))).toHaveLength(2);
    expect(text).not.toContain(block.id);
    expect(text).not.toContain(offer.id);
    expect(text.split("\n").at(-1)).toBe(url + "/booking#" + b.receiptId);
    expect((await call(path)).replacementOptions).toEqual(
      [times[1], times[3]].map((d) => d.toISOString()),
    );
    await guest.goto(text.split("\n").at(-1));
    await button(guest, "Choose another time").click();
    await expect(guest.locator(".av-slot")).toHaveCount(2);
    await shot(guest, "replacement-guest");
    await guest.locator(".av-slot").last().click();
    await button(guest, "Confirm change").click();
    await expect(guest.getByText("You’re booked")).toBeVisible({ timeout: 20000 });
    expect(await call(path)).toMatchObject({
      status: "accepted",
      start: times[3].toISOString(),
      uid: b.uid,
    });
    expect((await guest.request.get(api + "i/" + offer.id)).status()).toBe(410);
    await phone.goto(page);
    await ask();
    await expect(button(dialog, "Remove option 1")).toBeVisible();
    await expect(button(dialog, "Remove option 2")).toHaveCount(0);
    await call(path + "/note", { note: "Local adjustment" });
    await save.click();
    await expect(dialog.getByRole("alert")).toContainText(/changed|latest|review|updated/i);
    expect((await call(path)).status).toBe("accepted");
  } finally {
    await phone.context().close();
  }
  console.log(
    "Passed one-time replacements, mobile edits, alternative conflicts, private copy, lost reply, stale host, guest move and consumed link.",
  );
}
