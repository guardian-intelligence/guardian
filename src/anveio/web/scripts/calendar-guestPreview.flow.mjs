import { expect } from "@playwright/test";
export async function guestPreviewFlow({ hostPage, url, label, button, visit, shot, output }) {
  const phone = await visit(320, 640, "America/New_York", "light", true);
  try {
    for (const page of [hostPage, phone]) {
      const mobile = page === phone;
      const writes = [];
      const observe = (r) => {
        if (r.url().includes("/calendar/api/v2/") && r.method() !== "GET")
          writes.push(r.method() + " " + new URL(r.url()).pathname);
      };
      page.on("request", observe);
      await page.goto(url + "?email=ignored%40example.test&name=Ignore");
      const open = button(page, "Preview invite");
      await expect(open).toHaveCount(0);
      await label(page, "Meeting title").fill("Review the plans");
      if (mobile) await page.getByRole("button", { name: /^Organizer and location,/ }).tap();
      await label(page, "Organizer").fill("River");
      await page.getByPlaceholder("Address or meeting URL").fill("Private studio");
      await page.locator("summary").filter({ hasText: "More options" }).first().click();
      await page.getByRole("switch", { name: "Hide location until confirmed" }).check();
      await page.getByRole("switch", { name: "Require approval" }).check();
      await page.getByRole("switch", { name: "Allow extra guests" }).uncheck();
      await page.getByRole("textbox", { name: "Description" }).fill("Please bring a sketch.");
      if (!mobile) {
        await button(page, "Booking form").click();
        await button(page, "Add question").click();
        const question = page
          .getByRole("dialog")
          .filter({ has: page.getByLabel("Question", { exact: true }) })
          .last();
        await label(question, "Question").fill("How did you find us?");
        await button(question, "Save question").click();
        await button(page, "Done").click();
      }
      for (let i = 0; i < 16; i++) await button(page, "Next month").click();
      await page.locator(".av-grid button:enabled").nth(8).click();
      await button(page, "2:00pm").click();
      await button(page, "4:00pm").click();
      await expect(open).toBeEnabled();
      if (mobile) {
        await expect(open).toBeInViewport({ ratio: 1 });
        await expect(button(page, "Create link")).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: output + "/preview-bar.png" });
        await open.tap();
      } else {
        await open.focus();
        await page.keyboard.press("Enter");
      }
      const card = page.getByRole("dialog", { name: "Guest preview" });
      await expect(card).toContainText("Provided after confirmation");
      await expect(card).not.toContainText("Private studio");
      await expect(card).toContainText("Please bring a sketch.");
      await expect(card).toContainText("Requires host approval");
      await expect(card.locator(".av-slot")).toHaveCount(2);
      await button(card, "24h").click();
      await card.getByRole("button", { name: /^Time zone,/ }).click();
      await label(page, "Search time zones").fill("Tokyo");
      await button(page, "Asia/Tokyo").click();
      await expect(card).toContainText("Times shown in Asia/Tokyo");
      await expect(card.locator(".av-slot strong").first()).not.toHaveText("14:00");
      await shot(page, mobile ? "guest-preview-phone" : "guest-preview");
      await page.screenshot({
        path: output + (mobile ? "/view-guest-phone.png" : "/view-guest.png"),
      });
      if (!mobile) {
        await button(card, "Phone").click();
        expect((await card.locator(".av-booker").boundingBox()).width).toBeLessThanOrEqual(390);
      }
      const choice = card.locator(".av-slot").last();
      await choice.click();
      await expect(card.locator(".av-preview-title")).toBeFocused();
      const name = label(card, "Your name *"),
        email = label(card, "Email address *");
      await expect(name).toHaveValue("");
      await expect(email).toHaveValue("");
      await expect(button(card, "Add guests")).toHaveCount(0);
      if (!mobile)
        await card.getByRole("textbox", { name: /How did you find us/ }).fill("A colleague");
      await name.fill("Try this");
      await email.fill("example@example.test");
      await email.press("Enter");
      await expect(button(card, "Request booking")).toBeDisabled();
      await button(card, "Back").scrollIntoViewIfNeeded();
      await expect(button(card, "Close")).toBeInViewport({ ratio: 1 });
      await shot(page, mobile ? "guest-preview-fields-phone" : "guest-preview-fields");
      await page.screenshot({
        path: output + (mobile ? "/view-fields-phone.png" : "/view-fields.png"),
      });
      await button(card, "Back").click();
      await expect(choice).toBeFocused();
      await choice.click();
      await expect(name).toHaveValue("");
      await expect(email).toHaveValue("");
      await page.keyboard.press("Escape");
      await expect(card).toHaveCount(0);
      await expect(button(page, "2:00pm")).toHaveAttribute("aria-pressed", "true");
      await expect(button(page, "4:00pm")).toHaveAttribute("aria-pressed", "true");
      await expect(label(page, "Meeting title")).toHaveValue("Review the plans");
      await expect(page.locator(".av-choose .av-zone button").first()).not.toContainText("Tokyo");
      await expect(button(page, "Create link")).toBeEnabled();
      expect(writes).toEqual([]);
      page.off("request", observe);
    }
    console.log(
      "Passed preview selection, time zone, question privacy, isolated guest form and zero API writes on desktop and 320px phone.",
    );
  } finally {
    await phone.context().close();
  }
}
