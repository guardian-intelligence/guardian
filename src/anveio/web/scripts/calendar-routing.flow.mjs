import { expect } from "@playwright/test";
export async function routingFlow({ url, button, label, shot, hostPage, guest, other }) {
  const host = hostPage;
  await host.goto(url + "/routing");
  await button(host, "New form").click();
  await label(host, "Form name").fill("Talk to our team");
  await label(host, "Description").fill("Share your work email to find the right time.");
  await button(host, "Routes").click();
  await button(host, "Add route").click();
  await label(host, "Rule name").fill("Design partners");
  await label(host, "Condition 1 comparison").selectOption("like");
  await label(host, "Condition 1 value").fill("@partner.test");
  await shot(host, "route-editor");
  await button(host, "Test").click();
  const email = "team@partner.test";
  await label(host, "Work email *").fill(email);
  await button(host, "Test answers").click();
  await expect(host.getByRole("status").filter({ hasText: "Design partners" })).toContainText(
    "Matched",
  );
  await shot(host, "route-test");
  await button(host, "Create form").click();
  await expect(button(host, "Responses")).toBeVisible();
  const link = url + "/r/talk-to-our-team";
  await guest.goto(link);
  await label(guest, "Work email *").fill("sales@example.test");
  await shot(guest, "route-mobile");
  await button(guest, "Continue").click();
  await expect(guest.getByText("Thank you. We’ve received your answers.")).toBeVisible();
  await other.goto(link);
  await label(other, "Work email *").fill(email);
  await button(other, "Continue").click();
  await other.locator(".av-slot").first().click();
  await expect(label(other, "Email address *")).toHaveValue(email);
  await expect(other).toHaveURL(link);
  await other.reload();
  await label(other, "Your name *").fill("Routed Guest");
  await expect(label(other, "Email address *")).toHaveValue("");
  await label(other, "Email address *").fill(email);
  await label(other, "What do you need help with? *").fill("Design");
  await button(other, "Request booking").click();
  await expect(other.getByText("Your request is pending")).toBeVisible();
  await button(host, "Responses").click();
  await expect(host.locator(".av-rows>.av-item")).toHaveCount(2);
  await host.getByText(email, { exact: true }).click();
  await expect(host.getByRole("dialog")).toContainText("Office hours");
  await shot(host, "route-responses");
  await host.getByRole("link", { name: "View booking" }).click();
  await expect(host.getByRole("dialog")).toContainText("Routed Guest");
  console.log(
    "Passed routing editor, non-writing test, fallback, booking handoff, refresh and private response history.",
  );
}
