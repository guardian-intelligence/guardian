import { expect } from "@playwright/test";
export async function fieldsFlow({ url, button, label, shot, hostPage, guest }) {
  const h = hostPage;
  await h.goto(url + "/links");
  await button(h, "New link").click();
  await label(h, "Title").fill("Project notes");
  await button(h, "Continue").click();
  await button(h, "Booking form").click();
  const dialog = h.getByRole("dialog");
  const add = async (type, text) => {
    await button(h, "Add question").click();
    await dialog.getByRole("combobox", { name: "Answer type" }).selectOption(type);
    await label(dialog, "Question").fill(text);
    await dialog.getByRole("switch", { name: "Required" }).check();
  };
  const save = async () => {
    await button(dialog, "Save question").click();
    await expect(dialog).toHaveCount(0);
  };
  await add("checkboxGroup", "Project type");
  await expect(label(dialog, "Identifier")).toHaveValue("Project-type");
  await label(dialog, "Options, one per line").fill("Presentation\nWebsite\nOther");
  await save();
  await add("textarea", "Background");
  await dialog.getByRole("combobox", { name: "Show question" }).selectOption("Project-type");
  await dialog.getByRole("checkbox", { name: "Other" }).check();
  await label(dialog, "Minimum characters").fill("5");
  await dialog.getByRole("switch", { name: "Disable input when prefilled" }).check();
  await shot(h, "form-conditions");
  await save();
  await add("multiSelect", "Goals");
  await label(dialog, "Options, one per line").fill("Review\nResearch\nPlanning");
  await dialog.getByRole("switch", { name: "Disable input when prefilled" }).check();
  await save();
  await add("multiEmail", "Contributors");
  await save();
  await shot(h, "form-builder");
  await button(h, "Create link").click();
  await expect(h.getByRole("link", { name: "Project notes", exact: true })).toBeVisible();
  const p = guest;
  await p.goto(
    url +
      "/p/anveio/project-notes?name=Robin&email=robin%40example.test&Project-type=Other&Background=Create+prototype&Goals=Review&Goals=Planning&notes=Green&cal.tz=Asia%2FTokyo",
  );
  await p.locator(".av-slot").first().click();
  await expect(label(p, "Your name *")).toHaveValue("Robin");
  await expect(label(p, "Email address *")).toHaveValue("robin@example.test");
  await expect(p.getByRole("textbox", { name: "Background *", exact: true })).toBeDisabled();
  await expect(p.getByRole("textbox", { name: "Background *", exact: true })).toHaveValue(
    "Create prototype",
  );
  await expect(p.getByRole("listbox", { name: /Goals/ })).toBeDisabled();
  await expect(p.getByRole("listbox", { name: /Goals/ })).toHaveValues(["Review", "Planning"]);
  await p.getByRole("checkbox", { name: "Other" }).uncheck();
  await expect(p.getByRole("textbox", { name: "Background *", exact: true })).toHaveCount(0);
  await p.getByRole("checkbox", { name: "Other" }).check();
  await expect(p.getByRole("textbox", { name: "Background *", exact: true })).toBeEnabled();
  await expect(p.getByRole("textbox", { name: "Background *", exact: true })).toHaveValue("");
  await p.getByRole("textbox", { name: "Background *", exact: true }).fill("A design system");
  await label(p, "Contributors *").fill("ada@example.test,eva@example.test");
  await shot(p, "form-mobile");
  await button(p, "Confirm").click();
  await expect(p.getByText("You’re booked")).toBeVisible();
  await h.goto(url + "/bookings");
  await h.getByText("Project notes · Robin").click();
  await expect(dialog).toContainText("A design system");
  await expect(dialog).toContainText("eva@example.test");
  await expect(dialog).toContainText("Planning");
  console.log(
    "Passed multi-select and multi-email answers, conditional visibility, URL prefills and owner review.",
  );
}
