import { expect } from "@playwright/test";
export async function optimizedFlow({ url, button, label, shot, hostPage, guest }) {
  const headers = { "x-anveio-workspace": "local" };
  const post = async (path, data) => {
    const res = await hostPage.request.post(url + "/api/v2/" + path, { headers, data });
    expect(res.ok()).toBe(true);
    return (await res.json()).data;
  };
  const date = new Date(Date.now() + 43 * 86400000).toISOString().slice(0, 10);
  const hours = await post("schedules", {
    name: "Flexible hours",
    timeZone: "UTC",
    availability: [],
    overrides: [{ date, startTime: "09:00", endTime: "11:30" }],
  });
  await post("busy", {
    scheduleId: hours.id,
    start: date + "T10:00:00Z",
    end: date + "T10:15:00Z",
  });
  const e = await post("event-types", {
    title: "Flexible office hours",
    scheduleId: hours.id,
    lengthInMinutes: 60,
  });
  const path = url + "/p/anveio/" + e.slug + "?timeZone=UTC";
  await guest.goto(path);
  await expect(guest.locator(".av-slot")).toHaveCount(1, { timeout: 20000 });
  await hostPage.goto(url + "/edit/" + e.id);
  await button(hostPage, "Availability").click();
  await hostPage.getByRole("switch", { name: /Optimize start times/ }).check();
  await button(hostPage, "Save").click();
  await expect(button(hostPage, "Saved")).toBeVisible({ timeout: 20000 });
  await guest.reload();
  await expect(guest.locator(".av-slot")).toHaveCount(2, { timeout: 20000 });
  const extra = guest.locator(".av-slot").filter({ hasText: "10:15am" });
  await expect(extra).toBeVisible();
  await shot(guest, "optimized-slots");
  await extra.click();
  await label(guest, "Your name *").fill("Pat");
  await label(guest, "Email address *").fill("pat@example.test");
  await button(guest, "Confirm").click();
  await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible({
    timeout: 20000,
  });
  await expect(guest.locator("main")).toContainText("10:15am");
  console.log(
    "Passed opt-in optimized times and guest booking after a fifteen-minute interruption.",
  );
}
