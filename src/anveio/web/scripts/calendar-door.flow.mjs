import { expect } from "@playwright/test";
export async function doorFlow({ url, button, label, shot, hostPage, guest }) {
  const h = hostPage;
  const root = url + "/api/v2/events";
  const day = new Date(Date.now() + 65 * 86400000).toISOString().slice(0, 10);
  const headers = { "x-anveio-workspace": "local" };
  const event = await h.request.post(root, {
    headers,
    data: {
      title: "Evening showcase",
      timeZone: "UTC",
      startTime: day + "T20:00:00Z",
      endTime: day + "T21:00:00Z",
      kind: "series",
      repeat: { frequency: "weekly", count: 2 },
    },
  });
  expect(event.ok()).toBeTruthy();
  const e = (await event.json()).data;
  expect(
    (await h.request.post(root + "/" + e.id + "/publish", { headers, data: {} })).ok(),
  ).toBeTruthy();
  await guest.goto(url + "/e/" + e.slug);
  await button(guest, "Register").click();
  const form = guest.getByRole("dialog");
  await label(form, "Your name").fill("Jo Guest");
  await label(form, "Email address").fill("jo-pass@example.test");
  await button(form, "Confirm registration").click();
  const pass = guest.getByRole("img", { name: "Event check-in code" });
  await expect(pass).toBeVisible({ timeout: 30000 });
  const buffer = await pass.screenshot();
  await shot(guest, "event-pass-mobile");
  await h.goto(url + "/events/" + e.id);
  const filter = h.getByRole("combobox", { name: "Filter by session" });
  await filter.selectOption(e.sessions[1].id);
  await button(h, "Scan pass").click();
  const modal = h.getByRole("dialog");
  const read = () =>
    modal
      .locator('input[type="file"]')
      .setInputFiles({ name: "mobile-pass.png", mimeType: "image/png", buffer });
  await read();
  await expect(modal.getByRole("alert")).toContainText("valid for the selected event", {
    timeout: 20000,
  });
  await button(modal, "Done").click();
  await filter.selectOption(e.sessions[0].id);
  await button(h, "Scan pass").click();
  let requests = [];
  const record = (req) => {
    if (req.url().includes("/check-ins")) requests.push(req);
  };
  h.on("request", record);
  await read();
  await expect(modal.getByRole("status")).toContainText("Checked in", { timeout: 20000 });
  await expect(modal.getByRole("status")).toContainText("Jo Guest");
  await shot(h, "event-door");
  await read();
  await expect(modal.getByRole("status")).toContainText("Already checked in", { timeout: 20000 });
  h.off("request", record);
  expect(requests).toHaveLength(2);
  for (const req of requests) {
    expect(req.url()).toBe(root + "/" + e.id + "/check-ins");
    expect(req.method()).toBe("POST");
    expect(Object.keys(req.postDataJSON()).sort()).toEqual(["checkInToken", "sessionId"]);
    expect(req.postDataJSON().checkInToken).not.toBe(new URL(guest.url()).hash.slice(1));
  }
  await button(modal, "Done").click();
  await guest.reload();
  await expect(guest.getByText(/Checked in at/)).toBeVisible();
  await expect(pass).toHaveCount(0);
  await button(h, "Undo check-in").click();
  await expect(button(h, "Check in")).toBeVisible();
  await guest.reload();
  await expect(pass).toBeVisible();
  console.log(
    "Passed on-device QR decoding, wrong session, entry, repeat scan, undo and guest refresh.",
  );
}
