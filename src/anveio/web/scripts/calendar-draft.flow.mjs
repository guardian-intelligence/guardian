import { expect } from "@playwright/test";
export async function draftFlow({ hostPage, guest, visit, url, button, label, shot, drop }) {
  const h = hostPage,
    phone = await visit(320, 680, "Europe/London", "light", true);
  const path = url + "/api/v2/me/invite-draft";
  const headers = { "x-anveio-workspace": "local" };
  const saved = async () => (await (await h.request.get(path, { headers })).json()).data;
  const panel = (p) => p.getByRole("dialog", { name: "Saved draft", exact: true });
  const local = (p) =>
    p.evaluate(() =>
      JSON.stringify([Object.entries(sessionStorage), Object.entries(localStorage)]),
    );
  const title = "Quarterly studio review";
  const seen = [];
  const observe = (req) => {
    if (req.url() === path) seen.push(req.method());
  };
  try {
    h.on("request", observe);
    phone.on("request", observe);
    await h.goto(url);
    await label(h, "Meeting title").fill(title);
    await label(h, "Organizer").fill("River");
    await h.getByPlaceholder("Address or meeting URL").fill("Room for draft 19");
    await h.getByText("More options", { exact: true }).click();
    await h.getByRole("switch", { name: "Hide location until confirmed" }).check();
    await h.getByRole("switch", { name: "Allow extra guests" }).uncheck();
    await h.getByRole("textbox", { name: "Description" }).fill("Saved confidential description");
    await h.getByText("More options", { exact: true }).click();
    // Exercise stale draft rejection even if the first link no longer holds the times.
    await h.getByRole("switch", { name: "Hold these times" }).uncheck();
    await button(h, "24h").click();
    for (let i = 0; i < 19; i++) await button(h, "Next month").click();
    await h.locator(".av-grid button:enabled").nth(12).click();
    await button(h, "14:30").click();
    await button(h, "16:30").click();
    expect(seen).toEqual([]);
    await button(h, "Save draft").click();
    await expect(button(h, "Saved draft")).toBeVisible();
    expect(seen).toEqual(["PUT"]);
    const original = await saved();
    expect(original.draft.contents.invitation.options).toHaveLength(2);
    expect(original.draft.contents.h24).toBe(true);
    const year = original.draft.contents.day.slice(0, 4);
    await expect(h.locator(".av-choice-list .av-chip").first()).toContainText(year);
    expect(await local(h)).not.toContain("Room for draft");
    await shot(h, "draft-saved");
    await phone.goto(url);
    await expect(button(phone, "Resume draft")).toBeVisible();
    expect(seen).toEqual(["PUT"]);
    await expect(phone.locator("body")).not.toContainText("Room for draft");
    await button(phone, "Resume draft").tap();
    await expect(panel(phone)).toContainText(title);
    await expect(panel(phone)).toContainText(year);
    await expect(panel(phone)).not.toContainText("Room for draft");
    await shot(phone, "resume-draft-phone");
    await button(panel(phone), "Resume").tap();
    await expect(label(phone, "Meeting title")).toHaveValue(title);
    await expect(button(phone, "14:30")).toHaveAttribute("aria-pressed", "true");
    await expect(button(phone, "16:30")).toHaveAttribute("aria-pressed", "true");
    await phone.getByRole("button", { name: /^Organizer and location,/ }).tap();
    await expect(phone.getByPlaceholder("Address or meeting URL")).toHaveValue("Room for draft 19");
    await phone.getByText("More options", { exact: true }).tap();
    await expect(
      phone.getByRole("switch", { name: "Hide location until confirmed" }),
    ).toBeChecked();
    await expect(phone.getByRole("switch", { name: "Allow extra guests" })).not.toBeChecked();
    await expect(phone.getByRole("textbox", { name: "Description" })).toHaveValue(
      "Saved confidential description",
    );
    await label(phone, "Meeting title").fill(title + " on phone");
    await button(phone, "Update draft").tap();
    await expect(button(phone, "Update draft")).toHaveCount(0);
    expect((await saved()).version).toBe(original.version + 1);
    await label(h, "Meeting title").fill("Earlier tab edit");
    await button(h, "Update draft").click();
    await expect(button(h, "Review draft")).toBeVisible();
    await expect(button(h, "Create link")).toBeDisabled();
    await button(h, "Review draft").click();
    await expect(panel(h)).toContainText("on phone");
    await shot(h, "draft-review");
    await button(panel(h), "Resume").click();
    await expect(label(h, "Meeting title")).toHaveValue(title + " on phone");
    await expect(button(h, "Create link")).toBeEnabled();
    const lost = drop(h, url + "/api/v2/invites", 2);
    await button(h, "Create link").click();
    await expect(button(h, "Retry save")).toBeVisible();
    expect(lost).toHaveLength(2);
    expect(lost[0].id).toBe(lost[1].id);
    await h.reload();
    await button(h, "Find saved invitation").click();
    await expect(label(h, "Invitation link")).toBeVisible();
    await expect(h.locator(".av-invitation .av-line").first()).toContainText(year);
    expect((await saved()).draft).toBeNull();
    const link = await label(h, "Invitation link").inputValue();
    await guest.goto(link);
    await expect(guest.locator(".av-slot")).toHaveCount(2);
    await expect(guest.getByRole("heading", { name: title + " on phone" })).toBeVisible();
    await expect(guest.locator("body")).not.toContainText("Room for draft");
    await button(phone, "Create link").tap();
    await expect(phone.getByRole("alert")).toContainText("changed or closed");
    await expect(button(phone, "Create link")).toBeDisabled();
    await button(phone, "Review draft").tap();
    await expect(panel(phone)).toContainText("published");
    await button(panel(phone), "Continue as new").tap();
    await expect(phone.getByText(/saved draft changed or closed/)).toHaveCount(0);
    await phone.goto(url);
    await label(phone, "Meeting title").fill("Save without dates");
    const dropped = drop(phone, path, 1);
    await button(phone, "Save draft").tap();
    await expect(button(phone, "Review draft")).toBeVisible();
    expect(dropped[0].status).toBe(200);
    await button(phone, "Review draft").tap();
    await expect(panel(phone)).toContainText("No times selected");
    await button(panel(phone), "Resume").tap();
    await expect(label(phone, "Meeting title")).toHaveValue("Save without dates");
    await button(phone, "Saved draft").tap();
    await button(panel(phone), "Delete draft").tap();
    await button(phone.getByRole("dialog"), "Cancel").tap();
    await button(panel(phone), "Delete draft").tap();
    await button(phone.getByRole("dialog"), "Confirm deletion").tap();
    await expect(button(phone, "Save draft")).toBeVisible();
    await expect(label(phone, "Meeting title")).not.toHaveValue("Save without dates");
    expect((await saved()).draft).toBeNull();
    expect(seen).toContain("DELETE");
    expect(await local(phone)).not.toMatch(/Room for draft|Saved confidential/);
    console.log(
      "Passed explicit cross-device draft save, stale edit, dropped replies, publication once and deliberate deletion.",
    );
  } finally {
    h.off("request", observe);
    phone.off("request", observe);
    await phone.context().close();
  }
}
