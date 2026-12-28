import { expect } from "@playwright/test";
export async function defaultsFlow({ url, button, label, shot, hostPage, guest }) {
  const h = hostPage;
  await h.goto(url);
  await label(h, "Meeting title").fill("Call to review");
  for (const time of ["22:10", "23:10"]) {
    await label(h, "Custom time").fill(time);
    await button(h, "Add custom time").click();
  }
  await h.getByText("More options", { exact: true }).click();
  await button(h, "Booking form").click();
  const editor = h.getByRole("dialog", { name: "Booking form", exact: true });
  await button(editor, "Phone").click();
  await editor.getByRole("button", { name: /^Edit Your name/ }).click();
  const edit = h.getByRole("dialog", { name: "Edit Name", exact: true });
  await edit.getByRole("combobox", { name: "Name format" }).selectOption("splitName");
  await edit.getByRole("switch", { name: "Require last name" }).check();
  await button(edit, "Apply changes").click();
  for (const key of ["Meeting topic", "Reason for rescheduling"]) {
    await editor.getByRole("button", { name: "Edit " + key }).click();
    const modal = h.getByRole("dialog", { name: "Edit " + key, exact: true });
    await modal.getByRole("combobox", { name: "Visibility" }).selectOption("required");
    if (key === "Meeting topic")
      await modal.getByRole("switch", { name: "Disable input when prefilled" }).check();
    await button(modal, "Apply changes").click();
  }
  await shot(h, "one-off-questions");
  await button(editor, "Done").click();
  await button(h, "Create link").click();
  const link = await label(h, "Invitation link").inputValue();
  await guest.goto(
    link +
      "?title=Evaluation&name=Jo+Smith&attendeePhoneNumber=%2B12025550120&email=ignored%40example.test",
  );
  await guest.locator(".av-slot").first().click();
  await expect(label(guest, "First name *")).toHaveValue("Jo");
  await expect(label(guest, "Last name *")).toHaveValue("Smith");
  await expect(guest.getByRole("textbox", { name: /Email address/ })).toHaveCount(0);
  await expect(label(guest, "Phone number *")).toHaveValue("+12025550120");
  await expect(label(guest, "Meeting topic *")).toBeDisabled();
  await shot(guest, "phone-only");
  await button(guest, "Confirm").click();
  await expect(guest.getByText("+12025550120")).toBeVisible();
  await expect(guest.locator("main")).not.toContainText("ignored@example.test");
  await expect(guest).toHaveURL(/\/calendar\/booking#[\w-]+$/);
  await button(guest, "Reschedule").click();
  await guest.locator(".av-slot").first().click();
  const reason = guest.getByRole("textbox", { name: "Reason for rescheduling *", exact: true });
  await button(guest, "Confirm change").click();
  await expect(reason).toBeVisible();
  await reason.fill("Transit delay");
  await button(guest, "Confirm change").click();
  await expect(guest.getByText("You’re booked")).toBeVisible({ timeout: 20000 });
  await h.goto(url + "/bookings");
  await h.getByText("Call to review · Jo Smith").click();
  const details = h.getByRole("dialog");
  await expect(details).toContainText("+12025550120");
  await expect(details).toContainText("Evaluation");
  await expect(details).not.toContainText("ignored@example.test");
  console.log(
    "Passed one-off phone-only booking, split name, topic lock and required reason to move.",
  );
}
