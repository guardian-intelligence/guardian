import { expect } from "@playwright/test";
export async function previewFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const headers = { "x-anveio-workspace": "local" };
  const api = url + "/api/v2/";
  const make = async (kind, data) => {
    const res = await guest.request.post(api + kind, { headers, data });
    expect(res.status()).toBe(201);
    return (await res.json()).data;
  };
  const remove = async (kind, id) =>
    expect((await guest.request.delete(api + kind + "/" + id, { headers })).ok()).toBe(true);
  await h.goto(url);
  await label(h, "Meeting title").fill("Choice after a conflict");
  await expect(button(h, "8:00am")).toBeVisible();
  await button(h, "Next month").click();
  await expect(button(h, "4:30pm")).toBeEnabled();
  const lookup = h.waitForResponse(
    (r) => r.url().includes("/invites/availability?") && r.status() === 200,
  );
  await button(h, "Next month").click();
  const { data: rows } = await (await lookup).json();
  const start = rows[17].start;
  const later = (n) => new Date(Date.parse(start) + 60000 * n).toISOString();
  await button(h, "4:30pm").click();
  await button(h, "8:00am").click();
  await expect(h.locator(".av-invite-hours")).toContainText("outside");
  const block = await make("busy", {
    title: "Hidden calendar title",
    start: later(30),
    end: later(45),
  });
  await h.getByText("More options", { exact: true }).click();
  await h.getByText("Notice and buffers", { exact: true }).click();
  await label(h, "After meeting in minutes").fill("5");
  await expect(h.getByRole("alert")).toContainText("blocked time");
  await expect(button(h, "Create link")).toBeDisabled();
  await expect(button(h, "4:30pm")).toHaveAttribute("title", /blocked time/);
  await h.getByText("More options", { exact: true }).click();
  await h.locator(".av-invite-check summary").click();
  await expect(h.locator(".av-invite-check")).not.toContainText("Hidden calendar");
  await shot(h, "invite-conflicts");
  await remove("busy", block.id);
  await button(h, "Check availability again").click();
  await expect(button(h, "Create link")).toBeEnabled();
  const reserved = await make("invites", {
    title: "Other window",
    lengthInMinutes: 30,
    options: [start],
  });
  await button(h, "Create link").click();
  await expect(h.getByRole("alert")).toContainText("conflicts");
  await expect(button(h, "Create link")).toBeDisabled();
  await expect(h.locator(".av-chip.danger")).toHaveAttribute("title", /Another invitation/);
  await expect(label(h, "Meeting title")).toHaveValue("Choice after a conflict");
  await h.locator(".av-chip.danger").click();
  await expect(h.locator(".av-chip")).toHaveCount(1);
  await button(h, "Create link").click();
  const link = await label(h, "Invitation link").inputValue();
  const { data: invite } = await (
    await h.request.get(api + "invites/" + link.split("/").at(-1), { headers })
  ).json();
  expect(invite.afterEventBuffer).toBe(5);
  const interruption = await make("busy", {
    start: invite.options[0],
    end: new Date(Date.parse(invite.options[0]) + 60000).toISOString(),
  });
  await guest.goto(url + "/bookings");
  await guest.getByText(/Open one-off invites/).click();
  const panel = guest.getByRole("region", { name: "Choice after a conflict invite" });
  await expect(panel).toContainText("No times currently available");
  await expect(panel).toContainText("blocked time");
  await shot(guest, "conflicted-open");
  await remove("busy", interruption.id);
  await remove("invites", reserved.id);
  await remove("invites", invite.id);
  console.log(
    "Passed draft and open conflict decisions, outside hours, concurrent changes and recovery.",
  );
}
