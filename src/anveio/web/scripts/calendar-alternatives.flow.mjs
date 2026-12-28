import { expect } from "@playwright/test";
export async function alternativesFlow({
  hostPage: h,
  guest,
  visit,
  url,
  button,
  label,
  shot,
  drop,
}) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const create = async (path, data) => {
    const res = await h.request.post(api + path, { headers, data });
    const reply = await res.json();
    expect(res.status(), JSON.stringify(reply.error)).toBe(201);
    return reply.data;
  };
  const day = (n) => new Date(Date.now() + (192 + n) * 86400000).toISOString().slice(0, 10);
  const at = (n, time) => day(n) + "T" + time + ":00.000Z";
  const offered = [at(0, "17:12"), at(1, "17:18"), at(2, "17:23")];
  const invite = await create("invites", {
    title: "Layout handoff",
    lengthInMinutes: 35,
    options: offered,
    timeZone: "America/Los_Angeles",
    holdOptions: true,
  });
  const busy = await create("busy", {
    title: "Private school pickup",
    start: at(4, "09:00"),
    end: at(4, "10:00"),
  });
  const link = url + "/i/" + invite.id;
  const request = api + "i/" + invite.id + "/alternatives";
  const status = async () =>
    (await (await h.request.get(api + "invites/" + invite.id + "/status", { headers })).json())
      .data;
  // A stale form must not add ideas to the organizer’s replacement meeting.
  const previous = await create("invites", {
    title: "Original plan",
    lengthInMinutes: 15,
    options: [at(9, "14:23")],
    holdOptions: false,
  });
  const prior = url + "/i/" + previous.id;
  await guest.goto(prior + "?timeZone=America%2FNew_York");
  const tools = () => guest.evaluate(() => window.calendarTestTools.size);
  await expect.poll(tools).toBe(3);
  await button(guest, "Suggest other times").click();
  await expect.poll(tools).toBe(0);
  const requestForm = guest.getByRole("dialog", { name: "Suggest other times" });
  const when = label(requestForm, "Suggested date");
  const which = label(requestForm, "Suggested time");
  const sunday = (month, week) => {
    const year = new Date().getUTCFullYear();
    const candidate = (y) => {
      const start = new Date(Date.UTC(y, month - 1, 1));
      start.setUTCDate(1 + ((7 - start.getUTCDay()) % 7) + week * 7);
      return start;
    };
    const first = candidate(year);
    return (first > Date.now() ? first : candidate(year + 1)).toISOString().slice(0, 10);
  };
  await when.fill(sunday(3, 1));
  await which.fill("02:30");
  await expect(requestForm.getByRole("alert")).toContainText("doesn’t exist");
  await expect(button(requestForm, "Add time")).toBeDisabled();
  await when.fill(sunday(11, 0));
  await which.fill("01:30");
  await expect(requestForm.getByRole("button", { name: /^Add / })).toHaveCount(2);
  await shot(guest, "suggest-fold");
  await when.fill(day(7));
  await which.fill("12:10");
  await button(requestForm, "Add time").click();
  const edited = await h.request.patch(api + "invites/" + previous.id, {
    headers: { ...headers, "if-match": String(previous.version) },
    data: { title: "Revised plan" },
  });
  expect(edited.status()).toBe(200);
  await button(requestForm, "Share suggestions").click();
  await expect(requestForm.getByRole("alert")).toContainText("invitation changed");
  await button(requestForm, "Check invitation").click();
  await expect(guest.getByRole("heading", { name: "Revised plan" })).toBeVisible();
  await expect.poll(tools).toBe(3);
  await h.request.delete(api + "invites/" + previous.id, { headers });
  const phone = await visit(360, 780, "Asia/Kathmandu", "light", true);
  try {
    await h.goto(url + "/invitation/" + invite.id);
    await expect(label(h, "Invitation link")).toHaveValue(link);
    await phone.goto(link);
    await expect(phone.locator(".av-slot")).toHaveCount(3);
    await button(phone, "Suggest other times").tap();
    const form = phone.getByRole("dialog");
    await expect(form).toContainText(/Asia\/Kath?mandu/);
    const pick = async (d, time) => {
      await label(form, "Suggested date").fill(day(d));
      await label(form, "Suggested time").fill(time);
      await button(form, "Add time").tap();
    };
    await pick(4, "15:00");
    await pick(4, "15:00");
    await expect(form.getByRole("alert")).toContainText("already");
    await pick(5, "18:03");
    await pick(6, "19:31");
    await expect(form.getByRole("button", { name: /^Remove / })).toHaveCount(3);
    await form
      .getByRole("button", { name: /^Remove / })
      .last()
      .tap();
    await expect(form.getByRole("button", { name: /^Remove / })).toHaveCount(2);
    await shot(phone, "guest-suggestions");
    const lost = drop(phone, request, 1);
    await button(form, "Share suggestions").tap();
    await expect(form.getByRole("alert")).toBeVisible();
    expect(lost[0].status).toBe(200);
    await button(form, "Share suggestions").tap();
    await expect(form.getByRole("heading", { name: "Suggestions saved" })).toBeVisible();
    await expect(form).not.toContainText("Private school pickup");
    await button(form, "Done").tap();
    const initial = await status();
    expect(initial.options.map((o) => o.start)).toEqual(offered);
    expect(initial.alternatives).toHaveLength(1);
    expect(initial.alternatives[0].starts).toEqual([at(4, "09:15"), at(5, "12:18")]);
    await h.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(h.getByRole("link", { name: "Review suggestions" })).toBeVisible();
    await h.getByRole("button", { name: /^Booking activity/ }).click();
    const alert = h.getByRole("article").filter({ hasText: "Layout handoff" });
    await expect(alert).toContainText("Different times suggested");
    await alert.getByRole("link", { name: "Review times" }).click();
    await button(h, "Review times").click();
    const review = h.getByRole("dialog", { name: "Guest suggestions" });
    const boxes = review.getByRole("checkbox");
    await expect(boxes.first()).toBeDisabled();
    await expect(review).toContainText("A blocked time overlaps");
    await boxes.nth(1).check();
    const apply = button(review, "Use selected times");
    await expect(apply).toBeEnabled();
    await boxes.last().check();
    await expect(apply).toBeDisabled();
    await boxes.last().uncheck();
    await shot(h, "review-suggestions");
    await apply.click();
    expect((await status()).options.map((o) => o.start)).toEqual(offered);
    await button(h, "Save changes").click();
    await expect(label(h, "Invitation link")).toHaveValue(link);
    expect((await status()).alternatives).toBeUndefined();
    await phone.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(phone.locator(".av-slot")).toHaveCount(1);
    await phone.locator(".av-slot").first().tap();
    await label(phone, "Your name *").fill("Guest");
    await label(phone, "Email address *").fill("guest@example.test");
    await button(phone, "Confirm").tap();
    await expect(phone.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    expect((await status()).booking.start).toBe(at(5, "12:18"));
    expect((await h.request.get(api + "i/" + invite.id)).status()).toBe(410);
  } finally {
    await phone.context().close();
    await h.request.delete(api + "busy/" + busy.id, { headers });
  }
  console.log(
    "Passed anonymous alternatives, lost response, private conflict, owner review, replacing options and guest booking on the original link.",
  );
}
