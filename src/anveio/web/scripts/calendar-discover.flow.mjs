import { expect } from "@playwright/test";
export async function discoverFlow({ url, button, label, shot, hostPage, guest, other }) {
  const page = hostPage;
  const inside = async (host) => {
    expect(
      await host.locator(".av-discovery-card").evaluateAll(
        (cards) =>
          cards.length > 0 &&
          cards.every((card) => {
            const outer = card.getBoundingClientRect(),
              details = card.querySelector(".av-card-details").getBoundingClientRect();
            return (
              details.bottom <= outer.bottom + 1 &&
              details.right <= outer.right + 1 &&
              details.height > 60
            );
          }),
      ),
    ).toBe(true);
  };
  const headers = { "x-anveio-workspace": "local" };
  async function post(path, data) {
    const response = await page.request.post(url + "/api/v2/" + path, { headers, data });
    const json = await response.json();
    expect(response.ok(), JSON.stringify(json)).toBeTruthy();
    return json.data;
  }
  const link = (title, slug) =>
    post("event-types", {
      title,
      slug,
      lengthInMinutes: 45,
      description: "No experience needed. Bring your own instrument.",
    });
  await link("Cello lesson", "cello-lesson");
  for (const [title, slug, category, priceInCents] of [
    ["Group movement", "group-movement", "sports", 1700],
    ["Virtual guitar", "online-guitar", "lessons", 5000],
    ["Quick cut", "quick-cut", "barbers", 2000],
    ["Puppy class", "puppy-class", "pets", 3500],
  ]) {
    const e = await post("event-types", { title, slug, lengthInMinutes: 30 });
    await post("discover/services", {
      eventTypeId: e.id,
      category,
      online: slug === "online-guitar",
      city: "Seattle",
      priceInCents,
    });
  }
  await page.goto(url + "/links");
  await button(page, "List on Discover · Cello lesson").click();
  const modal = page.getByRole("dialog");
  await label(modal, "Service headline").fill("Cello for beginners");
  await modal.getByRole("combobox", { name: "Category" }).selectOption("lessons");
  await label(modal, "Specialty").fill("cello");
  await label(modal, "City").fill("Seattle");
  await label(modal, "Neighborhood").fill("Capitol Hill");
  await label(modal, "ZIP or postal code").fill("98122");
  await label(modal, "Price in USD").fill("45");
  await label(modal, "New client discount (%)").fill("20");
  await shot(page, "service-editor");
  await button(modal, "List service").click();
  await expect(modal).toHaveCount(0);
  await button(page, "Manage listing for Cello lesson").click();
  await button(modal, "Favorite").click();
  await expect(button(modal, "Remove favorite")).toBeVisible();
  await button(modal, "Close").click();
  await button(page, "Saved services").click();
  await expect(modal.getByText("Cello for beginners")).toBeVisible();
  await label(modal, "Service needed").fill("cello");
  await modal.getByRole("combobox", { name: "Category" }).selectOption("lessons");
  await label(modal, "Area").fill("Seattle");
  await button(modal, "Save request").click();
  await expect(modal.getByText("Cello for beginners")).toHaveCount(2);
  await shot(page, "service-saved");
  await button(modal, "Close").click();
  await other.goto(url + "/discover");
  await expect(other.getByText("Browse by category")).toBeVisible();
  await shot(other, "discover-home");
  await label(other, "Where").fill("Seattle");
  await button(other, "Search").click();
  await expect(other.getByText("Cello for beginners")).toBeVisible();
  await inside(other);
  await shot(other, "discover-results");
  await label(other, "Sort services").selectOption("cheapest");
  await expect(other.locator(".av-discovery-card").first().getByRole("heading")).toHaveText(
    "Group movement",
  );
  await button(other, "Filters").click();
  await other.getByRole("checkbox", { name: "New client offers" }).check();
  await button(other, "Apply filters").click();
  await expect(other.locator(".av-discovery-card")).toHaveCount(1);
  await button(other, "Save Cello for beginners").click();
  await other.getByRole("link", { name: "Saved 1" }).click();
  await expect(other.locator(".av-discovery-card")).toHaveCount(1);
  await button(other, "Options for Cello for beginners").click();
  await expect(other.getByRole("link", { name: "Book Cello for beginners" })).toBeVisible();
  await shot(other, "discover-options");
  await guest.goto(url + "/discover");
  await expect(guest.getByText("Browse by category")).toBeVisible();
  await shot(guest, "discover-phone");
  await label(guest, "Where").fill("98122");
  await label(guest, "What").fill("Cello");
  await guest.getByRole("button", { name: /When/ }).click();
  await expect(button(guest, "Tomorrow")).toBeVisible();
  await button(guest, "Tomorrow").click();
  await button(guest, "Reset").click();
  await button(guest, "Done").click();
  await button(guest, "Search").click();
  await expect(button(guest, "Save Cello for beginners")).toBeVisible();
  await inside(guest);
  await shot(guest, "discover-phone-results");
  await guest.locator('button[title="List"]').click();
  await guest.setViewportSize({ width: 320, height: 730 });
  await inside(guest);
  await shot(guest, "discover-phone-list");
  await guest.setViewportSize({ width: 390, height: 844 });
  await button(guest, "Options for Cello for beginners").click();
  await guest.getByRole("link", { name: "Book Cello for beginners" }).click();
  await expect(guest.getByText(/45 · 20% off/)).toBeVisible();
  await guest.locator(".av-slot").first().click();
  await label(guest, "Your name *").fill("Jess");
  await label(guest, "Email address *").fill("jess@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByText("You’re booked")).toBeVisible();
  await expect(guest.getByText(/45 · 20% off/)).toBeVisible();
  await button(page, "Manage listing for Cello lesson").click();
  await button(modal, "Remove from Discover").click();
  await button(modal, "Remove listing").click();
  await expect(modal).toHaveCount(0);
  await guest.reload();
  await expect(guest.getByText(/45 · 20% off/)).toBeVisible();
  await other.reload();
  await expect(other.getByRole("alert")).toContainText("listing is no longer available");
  console.log(
    "Passed service listing, workspace and device favorites, search, sort, price, booking snapshot and removal.",
  );
}
