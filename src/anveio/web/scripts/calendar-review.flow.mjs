import { expect } from "@playwright/test";
export async function reviewFlow({ hostPage, visit, url, button, shot }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const post = async (path, data) => {
    const r = await hostPage.request.post(api + path, { data, headers });
    const reply = await r.json();
    expect(r.ok(), JSON.stringify(reply)).toBe(true);
    return reply.data;
  };
  const start = new Date(Date.now() + 1196 * 86400000);
  start.setUTCHours(13, 17, 0, 0);
  const options = [0, 1].map((n) => new Date(+start + n * 86400000).toISOString());
  const link = await post("invites", {
    title: "Review our plan",
    timeZone: "UTC",
    options,
    lengthInMinutes: 23,
  });
  const b = await post("bookings", {
    eventTypeId: link.id,
    start: options[0],
    attendee: { name: "Alex", email: "alex@example.test", timeZone: "Europe/London" },
  });
  const path = "bookings/" + b.uid;
  const read = async () =>
    (await (await hostPage.request.get(api + path, { headers })).json()).data;
  const phone = await visit(360, 750, "America/Los_Angeles", "light", true);
  try {
    await phone.goto(url + "/bookings?uid=" + b.uid);
    const dialog = phone.getByRole("dialog");
    const field = dialog.getByRole("textbox", { name: "Private note", exact: true });
    const save = button(dialog, "Save note");
    const refresh = async () => {
      const done = phone.waitForResponse(
        (r) => r.url().includes("/workspace?view=appointment") && r.ok(),
      );
      await phone.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await done;
    };
    await expect(field).toBeVisible();
    await post(path + "/note", { note: "A note from the other tab" });
    await refresh();
    await expect(field).toHaveValue("A note from the other tab");
    await expect(save).toHaveCount(0);
    await field.fill("Local working copy");
    await post(path + "/note", { note: "Revised elsewhere" });
    await refresh();
    await expect(field).toHaveValue("Local working copy");
    await expect(dialog.getByText("Revised elsewhere", { exact: true })).toBeVisible();
    await expect(save).toBeDisabled();
    await shot(phone, "note-review");
    await button(dialog, "Keep my edit").click();
    await save.click();
    await expect(save).toHaveCount(0);
    expect((await read()).privateNote).toBe("Local working copy");
    await expect(field).toHaveValue("Local working copy");
    await field.fill("Another draft");
    await post(path + "/note", { note: "Correct note" });
    await save.click();
    await expect(button(dialog, "Use saved note")).toBeVisible();
    expect((await read()).privateNote).toBe("Correct note");
    await button(dialog, "Use saved note").click();
    await expect(field).toHaveValue("Correct note");
    await expect(save).toHaveCount(0);
    await button(dialog, "Cancel").click();
    const reason = dialog.getByRole("textbox", { name: /Reason/ });
    await reason.fill("Cannot join at this time");
    await post(path + "/reschedule", { start: options[1] });
    await refresh();
    await expect(
      dialog.getByRole("alert").filter({ hasText: "This booking changed" }),
    ).toBeVisible();
    await expect(button(dialog, "Cancel booking")).toHaveCount(0);
    await shot(phone, "booking-version");
    await button(dialog, "Review latest booking").click();
    await expect(button(dialog, "Cancel")).toBeVisible();
    expect((await read()).status).toBe("accepted");
    expect((await read()).start).toBe(options[1]);
    await button(dialog, "Cancel").click();
    await expect(reason).toHaveValue("");
    await reason.fill("No longer needed");
    await button(dialog, "Back").click();
    await button(dialog, "Cancel").click();
    await expect(reason).toHaveValue("");
    await button(dialog, "Cancel booking").click();
    await expect(dialog).toContainText("· cancelled");
    expect((await read()).status).toBe("cancelled");
    console.log(
      "Passed private note conflicts with and without a refresh, changed appointment and cancellation guard.",
    );
  } finally {
    await phone.context().close();
  }
}
