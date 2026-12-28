import { expect } from "@playwright/test";
export async function sequencesFlow({ url, button, label, shot, hostPage, guest, other }) {
  const headers = { "x-anveio-workspace": "local" };
  const api = async (path, data) => {
    const res = await hostPage.request.fetch(url + "/api/v2/" + path, {
      headers,
      method: data ? "POST" : "GET",
      data,
    });
    const body = await res.json();
    expect(res.ok(), JSON.stringify(body)).toBeTruthy();
    return body.data;
  };
  const scheduleId = (await api("schedules/default")).id;
  const host = (name) => api("hosts", { name, scheduleId });
  const a = await host("Aurora"),
    b = await host("Owen"),
    c = await host("Devon");
  const team = await api("organizations/local/teams", {
    name: "Interviews",
    hostIds: [a.id, b.id, c.id],
  });
  const link = (data) =>
    api("teams/" + team.id + "/event-types", {
      lengthInMinutes: 30,
      bookingFields: [
        { type: "textarea", label: "What should we cover?", slug: "topic", required: true },
      ],
      ...data,
    });
  const x = await link({
    title: "Intro call",
    slug: "seq-intro",
    schedulingType: "roundRobin",
    hosts: [{ userId: a.id }, { userId: b.id }],
    afterEventBuffer: 10,
  });
  const y = await link({
    title: "Panel interview",
    slug: "seq-panel",
    schedulingType: "collective",
    hosts: [{ userId: a.id }, { userId: c.id }],
    confirmationPolicy: { type: "always" },
  });
  await hostPage.goto(url + "/sequences/" + team.id);
  await button(hostPage, "New sequence").click();
  const dialog = hostPage.getByRole("dialog");
  await label(dialog, "Sequence title").fill("Studio interview");
  await label(dialog, "Meeting 1").selectOption(String(x.id));
  await label(dialog, "Meeting 2").selectOption(String(y.id));
  await button(dialog, "Move meeting 1 down").click();
  await expect(label(dialog, "Meeting 2")).toHaveValue(String(x.id));
  await button(dialog, "Move meeting 2 up").click();
  await shot(hostPage, "sequence-editor");
  await button(dialog, "Create sequence").click();
  await expect(dialog).toHaveCount(0);
  await expect(hostPage.getByRole("link", { name: "Preview" })).toHaveAttribute(
    "href",
    url + "/p/interviews/studio-interview",
  );
  await shot(hostPage, "sequences");
  await guest.goto(url + "/p/interviews");
  await guest.getByText("Studio interview", { exact: true }).click();
  await expect(guest.locator(".av-slot").first()).toBeVisible();
  await shot(guest, "sequence-mobile");
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Taylor");
  await label(guest, "Email address *").fill("taylor@example.test");
  await guest.getByRole("textbox", { name: /What should we cover/ }).fill("Product design");
  await shot(guest, "sequence-form");
  await button(guest, "Confirm meetings").click();
  const pending = guest.getByRole("heading", { name: "Awaiting confirmation" });
  await expect(pending).toBeVisible();
  const group = guest.url();
  expect(group).toContain("/sequence#");
  const segment = guest.getByRole("link", { name: /Intro call/ });
  const time = await segment.locator("p").innerText();
  const individual = new URL(await segment.getAttribute("href"), group);
  expect(individual.hash).not.toBe(new URL(group).hash);
  await other.goto(individual.href);
  await expect(other.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  await button(guest, "Reschedule all").click();
  await guest.locator(".av-slot").nth(1).click();
  await button(guest, "Confirm new times").click();
  await expect(pending).toBeVisible();
  await expect(segment.locator("p")).not.toHaveText(time);
  await shot(guest, "sequence-receipt");
  await button(hostPage, "Delete Studio interview").click();
  await button(dialog, "Delete sequence").click();
  await expect(dialog).toHaveCount(0);
  await guest.reload();
  await expect(pending).toBeVisible();
  await expect(button(guest, "Reschedule all")).toHaveCount(0);
  await button(guest, "Cancel remaining meetings").click();
  await button(guest, "Yes, cancel all").click();
  await expect(guest.getByRole("heading", { name: "Meetings closed" })).toBeVisible();
  await other.reload();
  await expect(other.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
  console.log(
    "Passed sequence builder, back-to-back guest booking, independent receipts, group move and cancellation after deletion.",
  );
}
