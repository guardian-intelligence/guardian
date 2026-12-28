import { expect } from "@playwright/test";
import { fold } from "./calendar-transitions.mjs";
export async function teamsFlow({ url, hostPage, guest, button, label, shot }) {
  const owner = hostPage;
  const modal = owner.getByRole("dialog");
  const tab = async (name) =>
    button(owner.getByRole("group", { name: "Team settings" }), name).click();
  const save = async () => {
    await button(modal, "Save").click();
    await expect(modal).toHaveCount(0);
  };
  await owner.goto(url + "/teams");
  await tab("Hosts");
  for (const name of ["Sam", "Kit", "Rae"]) {
    await button(owner, "Add host").click();
    await label(modal, "Host name").fill(name);
    await save();
    await expect(button(owner, "Edit " + name)).toBeVisible();
  }
  await tab("Teams");
  await button(owner, "New team").click();
  await label(modal, "Team name").fill("Studio consults");
  await expect(label(modal, "Team URL")).toHaveValue("studio-consults");
  for (const name of ["Sam", "Kit", "Rae"])
    await modal.getByRole("checkbox", { name, exact: true }).check();
  await label(modal, "Public description").fill("Discuss a project with us.");
  await shot(owner, "team-editor");
  await save();
  await expect(button(owner, "Edit Studio consults")).toBeVisible();
  await owner.getByRole("link", { name: "New team link" }).click();
  await label(owner, "Title").fill("Project consult");
  await expect(
    modal.getByRole("combobox", { name: "Scheduling team" }).locator("option:checked"),
  ).toHaveText("Studio consults");
  await button(owner, "Continue").click();
  await owner.getByRole("combobox", { name: "Role for Rae" }).selectOption("fixed");
  await shot(owner, "team-link");
  await button(owner, "Create link").click();
  await expect(owner.getByRole("link", { name: "Project consult", exact: true })).toBeVisible();
  await owner.goto(url + "/teams");
  await expect(owner.getByRole("group", { name: "Team settings" })).toBeVisible();
  await shot(owner, "team-directory");
  await tab("Limits");
  await button(owner, "New pool").click();
  await label(modal, "Pool name").fill("Consult limits");
  await modal.getByRole("checkbox", { name: "Project consult" }).check();
  await label(modal, "Per day").fill("1");
  await save();
  await expect(owner.getByRole("button", { name: /^Limits for Rae,/ })).toHaveCount(0);
  await owner.getByRole("button", { name: /^Limits for Kit,/ }).click();
  await modal.getByRole("spinbutton", { name: /Per day/ }).fill("2");
  await save();
  await expect(owner.getByRole("button", { name: /^Limits for Kit,/ })).toContainText("2 / day");
  await shot(owner, "pool");
  await tab("Time off");
  await button(owner, "Add time off").click();
  await modal.getByRole("combobox", { name: "Host", exact: true }).selectOption({ label: "Rae" });
  await label(modal, "From").fill(fold + "T01:30");
  await label(modal, "Until").fill(fold + "T02:30");
  await label(modal, "From occurrence").selectOption({ index: 2 });
  await shot(owner, "team-away");
  await save();
  await expect(button(owner, "Edit Rae time off")).toBeVisible();
  await guest.goto(url + "/p/studio-consults");
  await expect(guest.getByText("Discuss a project with us.")).toBeVisible();
  await guest.getByText("Project consult", { exact: true }).click();
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Example");
  await label(guest, "Email address *").fill("example@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
  const booking = (
    await (
      await owner.request.get(url + "/api/v2/bookings?attendeeEmail=example@example.test", {
        headers: { "x-anveio-workspace": "local" },
      })
    ).json()
  ).data.find((b) => b.title === "Project consult");
  expect(booking.hostNames).toContain("Rae");
  expect(booking.hostNames).toHaveLength(2);
  await guest.goto(url + "/teams");
  await expect(guest.getByRole("heading", { name: "Studio consults" })).toBeVisible();
  await shot(guest, "team-mobile");
  console.log(
    "Passed team setup, fixed host, pool, personal cap, repeated hour and public team booking.",
  );
}
