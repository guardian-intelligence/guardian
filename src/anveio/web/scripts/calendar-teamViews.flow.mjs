import { expect } from "@playwright/test";
export async function teamViewsFlow({ hostPage, url, label, button, shot }) {
  const h = hostPage;
  const res = await h.request.post(url + "/api/v2/organizations/local/teams", {
    headers: { "x-anveio-workspace": "local" },
    data: { name: "Community review" },
  });
  expect(res.ok()).toBeTruthy();
  await h.goto(url + "/bookings");
  await button(h, "Save view").click();
  const form = h.getByRole("dialog");
  await label(form, "View name").fill("Team consults");
  await form
    .getByRole("combobox", { name: "Save for" })
    .selectOption({ label: "Community review" });
  await form.getByRole("switch", { name: "Open by default" }).check();
  await button(form, "Save").click();
  await expect(label(h, "Saved views")).toContainText("Community review · Team consults");
  await h.reload();
  await expect(label(h, "Saved views").locator("option:checked")).toContainText(
    "Community review · Team consults",
  );
  await button(h, "Edit view").click();
  await expect(form.getByRole("combobox", { name: "Save for" })).toBeDisabled();
  await shot(h, "team-view");
  await button(form, "Delete").click();
  await button(form, "Confirm delete").click();
  await expect(label(h, "Saved views")).not.toContainText("Team consults");
  console.log("Passed team view scope, pinning, immutable ownership and cleanup.");
}
