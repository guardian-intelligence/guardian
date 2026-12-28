import { expect } from "@playwright/test";
export async function descriptionFlow({ hostPage, visit, url, button, label, shot }) {
  const h = hostPage;
  const phone = await visit(320, 700, "America/New_York", "light", true);
  const text = "Plan our visit",
    href = "https://guide.example.test/preparation";
  const modal = h.getByRole("dialog", { name: "Format description" });
  const area = modal.getByRole("textbox", { name: "Formatted description" });
  const style = modal.getByRole("combobox", { name: "Line style" });
  const press = (key) => h.keyboard.press(key);
  const type = (text) => h.keyboard.insertText(text);
  const action = async (name) => button(modal, name).click();
  const focus = () => expect(area).toBeFocused();
  try {
    await h.goto(url);
    await label(h, "Meeting title").fill("Your studio visit");
    await h.getByText("More options", { exact: true }).click();
    await h.getByRole("textbox", { name: "Description", exact: true }).fill(text);
    await button(h, "Format description").click();
    await expect(area).toHaveText(text);
    await area.click();
    await press("End");
    await style.selectOption("heading");
    await focus();
    await press("Enter");
    await action("Bold");
    await type("Bring a sketch.");
    await action("Bold");
    await press("Enter");
    await style.selectOption("bullet");
    await press("Control+i");
    await type("Tell us what you need.");
    await press("Control+i");
    await press("Enter");
    await type("Choose a date.");
    await expect(area.locator("strong")).toHaveText("Bring a sketch.");
    await expect(area.locator("em")).toHaveText("Tell us what you need.");
    await expect(area.locator("[data-kind=bullet]")).toHaveCount(2);
    await press("Enter");
    await press("Enter");
    await expect(style).toHaveValue("paragraph");
    await action("Link");
    await label(modal, "Link text").fill("Visitor guide");
    await label(modal, "Web address").fill("http://guide.example.test/");
    await action("Apply link");
    await expect(modal.getByRole("alert")).toContainText("HTTPS");
    await label(modal, "Web address").fill(href);
    await action("Apply link");
    await expect(area.locator(".av-text-link")).toHaveText("Visitor guide");
    await focus();
    await press("Control+k");
    await expect(label(modal, "Web address")).toHaveValue(href);
    await action("Unlink");
    await expect(area.locator(".av-text-link")).toHaveCount(0);
    await expect(area).toContainText("Visitor guide");
    await action("Undo");
    await expect(area.locator(".av-text-link")).toHaveText("Visitor guide");
    await press("End");
    await focus();
    await press("Enter");
    await area.evaluate((node) => {
      // Firefox creates a fresh store for constructed clipboard events.
      // Fill the event's own data without changing the system clipboard.
      const paste = new ClipboardEvent("paste", {
        clipboardData: new DataTransfer(),
        bubbles: true,
        cancelable: true,
      });
      const data = paste.clipboardData;
      data.setData("text/plain", "Contact us for directions.");
      data.setData(
        "text/html",
        '<img src="https://outside.example.test/track.png"><b>Untrusted paste</b>',
      );
      node.dispatchEvent(paste);
    });
    await expect(area).toContainText("Contact us for directions.");
    await expect(area.locator("img")).toHaveCount(0);
    await action("Undo");
    await expect(area).not.toContainText("Contact us");
    await action("Redo");
    await expect(area).toContainText("Contact us");
    await shot(h, "formatted-editor");
    await action("Apply");
    await expect(h.locator(".av-saved-description strong")).toHaveText("Bring a sketch.");
    await button(h, "Edit formatted description").click();
    await expect(area.locator(".av-text-link")).toHaveText("Visitor guide");
    await action("Cancel");
    await h.getByText("More options", { exact: true }).click();
    for (let i = 0; i < 21; i++) await button(h, "Next month").click();
    await h.locator(".av-grid button:enabled").nth(18).click();
    await label(h, "Custom time").fill("09:49");
    await button(h, "Add custom time").click();
    await button(h, "Preview invite").click();
    const preview = h.getByRole("dialog", { name: "Guest preview" });
    await expect(preview.locator(".av-rich-description li")).toHaveCount(2);
    await expect(preview.locator(".av-rich-description a")).toHaveCount(0);
    await expect(preview.locator(".av-text-link")).toHaveText("Visitor guide");
    await button(preview, "Close").click();
    await button(h, "Create link").click();
    const link = await label(h, "Invitation link").inputValue();
    await phone.goto(link);
    const details = phone.locator(".av-rich-description");
    await expect(details.getByRole("heading", { name: text })).toBeVisible();
    await expect(details.locator("li")).toHaveCount(2);
    await expect(details.locator("em")).toHaveText("Tell us what you need.");
    await expect(details.locator("img")).toHaveCount(0);
    const read = details.getByRole("link", { name: "Visitor guide" });
    await expect(read).toHaveAttribute("href", href);
    await expect(read).toHaveAttribute("rel", /noreferrer/);
    await expect(details).not.toContainText("Untrusted");
    await shot(phone, "formatted-guest");
    await phone.goto(url + "/links");
    await button(phone, "New link").tap();
    await label(phone, "Title").fill("Agenda for a visit");
    await button(phone, "Continue").tap();
    await button(phone, "Format description").tap();
    const dialog = phone.getByRole("dialog", { name: "Format description" });
    const body = dialog.getByRole("textbox", { name: "Formatted description" });
    await body.tap();
    await button(dialog, "Italic").tap();
    await phone.keyboard.insertText("Bring a question.");
    await expect(body.locator("em")).toHaveText("Bring a question.");
    const y = async (text) => Math.round((await button(dialog, text).boundingBox()).y);
    expect(await y("Apply")).toBe(await y("Cancel"));
    await shot(phone, "formatted-editor-phone");
    await button(dialog, "Apply").tap();
    await button(phone, "Create link").tap();
    await expect(
      phone.getByRole("link", { name: "Agenda for a visit", exact: true }),
    ).toBeVisible();
    await phone.getByRole("link", { name: "Agenda for a visit", exact: true }).tap();
    await button(phone, "Edit formatted description").tap();
    await expect(body.locator("em")).toHaveText("Bring a question.");
    await button(dialog, "Remove formatting").tap();
    await expect(phone.getByRole("textbox", { name: "Description", exact: true })).toHaveValue(
      "Bring a question.",
    );
    console.log(
      "Passed visual editing, keyboard, lists, paste, links, history, public rendering, mobile reusable link, removal and guest preview.",
    );
  } finally {
    await phone.context().close();
  }
}
