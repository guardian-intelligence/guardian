import { expect } from "@playwright/test";
export async function rosterFlow({ hostPage, guest, url, button, label, shot }) {
  const h = hostPage;
  const api = url + "/api/v2",
    headers = { "x-anveio-workspace": "local" };
  const scheduleId = (await (await h.request.get(api + "/schedules/default", { headers })).json())
    .data.id;
  const member = await h.request.post(api + "/hosts", {
    headers,
    data: { name: "Jess K", scheduleId },
  });
  const team = await h.request.post(api + "/organizations/local/teams", {
    headers,
    data: { name: "Evening Talks", hostIds: [(await member.json()).data.id] },
  });
  expect(team.ok()).toBeTruthy();
  await h.goto(url + "/events");
  await button(h, "New event").click();
  const dialog = h.getByRole("dialog");
  await label(dialog, "Event title").fill("Illustration clinic");
  await dialog
    .getByRole("combobox", { name: "Organizer" })
    .selectOption({ label: "Evening Talks" });
  await dialog.getByRole("checkbox", { name: "Jess K" }).check();
  const day = new Date(Date.now() + 95 * 86400000).toISOString().slice(0, 10);
  await label(dialog, "Starts").fill(day + "T19:00");
  await label(dialog, "Ends").fill(day + "T20:00");
  await shot(h, "event-roster");
  await button(dialog, "Save draft").click();
  await button(h, "Co-host drafts").click();
  const add = async (name) => {
    await label(dialog, "Co-host email").fill(name + "@example.test");
    await button(dialog, "Add draft").click();
    await expect(dialog.getByText(name + "@example.test", { exact: true })).toBeVisible();
  };
  await add("jo");
  await add("pat");
  await button(dialog, "Move pat@example.test up").click();
  await expect(button(dialog, "Move pat@example.test down")).toBeEnabled();
  await expect(button(dialog, "Move pat@example.test up")).toBeDisabled();
  await button(dialog, "Remove jo@example.test").click();
  await expect(dialog.getByText("jo@example.test", { exact: true })).toHaveCount(0);
  await button(dialog, "Done").click();
  await button(h, "Open registration").click();
  await expect(button(h, "Copy event link")).toBeVisible();
  await guest.goto(url + "/p/evening-talks");
  await guest.getByRole("link", { name: "Upcoming events" }).click();
  await guest.getByRole("link", { name: /Illustration clinic/ }).click();
  await expect(guest.getByText(/Jess K$/)).toBeVisible();
  await expect(guest.getByText(/pat@example/)).toHaveCount(0);
  await shot(guest, "public-hosts");
  console.log(
    "Passed local team event, private co-host drafts, roster controls and public event list.",
  );
}
