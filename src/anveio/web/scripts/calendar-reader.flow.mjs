import { expect } from "@playwright/test";
export async function readerFlow({ hostPage, guest, url }) {
  const headers = { "x-anveio-workspace": "local" };
  const response = await hostPage.request.post(url + "/api/v2/event-types", {
    headers,
    data: {
      title: "Introductory call",
      slug: "intro-call",
      lengthInMinutes: 25,
      confirmationPolicy: { type: "always" },
      location: "Private location",
      hideLocation: true,
    },
  });
  expect(response.status()).toBe(201);
  const profile = await (await hostPage.request.get(url + "/api/v2/me", { headers })).json();
  const directory = url + "/p/" + profile.data.username;
  const path = directory + "/intro-call";
  const document = await hostPage.request.get(path + ".md?email=none%40example.test");
  expect(document.status()).toBe(200);
  expect(document.headers()["content-type"]).toContain("text/markdown");
  const markdown = await document.text();
  expect(markdown).toContain("Introductory call");
  expect(markdown).not.toMatch(/none@|none%40|Private location/);
  const res = await hostPage.request.get(path);
  expect(res.headers().link).toContain(path + ".md");
  const html = await res.text();
  expect(html).toContain("ReservationPending");
  expect(html).toContain('rel="alternate"');
  expect(html).not.toContain("Private location");
  const guests = await hostPage
    .context()
    .browser()
    .newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    const page = await guests.newPage();
    await guests.route("**/*", (route) =>
      new URL(route.request().url()).origin === new URL(url).origin
        ? route.continue()
        : route.abort(),
    );
    await page.goto(path);
    await expect(page.getByRole("link", { name: "Booking instructions" })).toHaveAttribute(
      "href",
      path + ".md",
    );
    const summary = page.locator("noscript section p");
    await expect(summary).toBeInViewport();
    await expect(page.getByText("Loading calendar…")).not.toBeVisible();
    const help = page.locator("noscript > p");
    await expect(help).toBeInViewport();
    expect(await help.innerText()).toContain("Turn on JavaScript");
    expect(await summary.innerText()).toContain("The host must approve");
    const slots = await page.getByRole("link", { name: "Available times" }).getAttribute("href");
    const available = await page.request.get(slots);
    expect(available.status()).toBe(200);
    await page.goto(directory);
    await expect(page.getByRole("link", { name: "Booking instructions" })).toHaveAttribute(
      "href",
      directory + "/llms.txt",
    );
    const index = await page.request.get(directory + "/llms.txt");
    expect(await index.text()).toContain("intro-call.md");
  } finally {
    await guests.close();
  }
  await guest.goto(path);
  await expect(guest.getByRole("heading", { name: "Introductory call" })).toBeVisible();
  console.log(
    "Passed no-script instructions, host approval, visible fields, alternate URLs, live availability and HTML with JS enabled.",
  );
}
