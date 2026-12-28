import { expect } from "@playwright/test";
export async function weeklyFlow({ hostPage, visit, url, button, label, shot }) {
  const p = hostPage;
  const at = (d) => p.locator('[data-grid-day="' + d + '"]');
  const blocks = (day) => at(day).locator(".av-hours-block");
  const weekly = p.getByRole("region", { name: "Weekly availability" });
  const dialog = p.getByRole("dialog");
  await p.goto(url + "/availability");
  await button(p, "New schedule").click();
  await label(p, "Schedule name").fill("Studio week");
  await button(p, "Week").click();
  await expect(weekly).toBeVisible();
  await expect(blocks("Monday")).toHaveCount(1);
  const scroll = async () =>
    weekly.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await scroll();
  const xy = async (day, minute) => {
    const rect = await at(day).boundingBox();
    return { x: rect.x + rect.width / 2, y: rect.y + (minute * rect.height) / 1440 };
  };
  const plot = async (d1, m1, d2, m2) => {
    await scroll();
    const a = await xy(d1, m1);
    const b = await xy(d2, m2);
    await p.mouse.move(a.x, a.y);
    await p.mouse.down();
    await p.mouse.move(b.x, b.y, { steps: 8 });
  };
  await plot("Saturday", 600, "Saturday", 720);
  await expect(at("Saturday").locator(".av-destination")).toBeVisible();
  await p.mouse.up();
  await expect(blocks("Saturday")).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  await plot("Saturday", 650, "Monday", 690);
  await expect(at("Monday").locator(".av-destination")).toHaveAttribute("data-invalid", "true");
  await p.mouse.up();
  await expect(p.getByText("Choose hours that do not overlap.")).toBeVisible();
  await expect(blocks("Saturday")).toHaveCount(1);
  await plot("Saturday", 650, "Sunday", 710);
  await p.mouse.up();
  await expect(blocks("Sunday")).toHaveCount(1);
  await expect(blocks("Saturday")).toHaveCount(0);
  await plot("Sunday", 776, "Sunday", 855);
  await p.mouse.up();
  await expect(blocks("Sunday")).toContainText(/2:15|14:15/);
  await button(p, "Undo").click();
  await expect(blocks("Sunday")).toContainText(/1:00|13:00/);
  await plot("Sunday", 665, "Sunday", 675);
  await p.mouse.up();
  await expect(blocks("Sunday")).toContainText("11:15");
  await plot("Sunday", 720, "Friday", 780);
  await p.keyboard.press("Escape");
  await p.mouse.up();
  await expect(blocks("Sunday")).toContainText("11:15");
  await button(p, "Copy Sunday hours").click();
  await button(dialog, "Clear").click();
  await dialog.getByRole("checkbox", { name: "Saturday", exact: true }).check();
  await button(dialog, "Apply hours").click();
  await expect(blocks("Saturday")).toContainText("11:15");
  await shot(p, "hours-week");
  await blocks("Sunday").click();
  await expect(dialog).toBeVisible();
  await label(dialog, "Start time").fill("11:07");
  await label(dialog, "End time").fill("00:00");
  await expect(dialog).toContainText("Ends at midnight");
  await button(dialog, "Apply hours").click();
  await button(p, "List").click();
  const exact = p.getByRole("group", { name: "Sunday hours 1" });
  await expect(label(exact, "Start time")).toHaveValue("11:07");
  await expect(label(exact, "End time")).toHaveValue("00:00");
  await button(p, "Week").click();
  await button(p, "Add hours on Monday").click();
  await label(dialog, "Start time").fill("15:00");
  await expect(button(dialog, "Apply hours")).toBeDisabled();
  await label(dialog, "Start time").fill("18:10");
  await label(dialog, "End time").fill("18:50");
  await button(dialog, "Apply hours").click();
  await expect(blocks("Monday")).toHaveCount(2);
  await button(p, "Save schedule").click();
  const selected = label(p, "Select schedule");
  await expect(selected.locator("option:checked")).toHaveText("Studio week");
  const id = await selected.inputValue();
  const get = async () =>
    (
      await (
        await p.request.get(url + "/api/v2/schedules/" + id, {
          headers: { "x-anveio-workspace": "local" },
        })
      ).json()
    ).data;
  expect((await get()).availability).toContainEqual({
    days: ["Sunday"],
    startTime: "11:07",
    endTime: "24:00",
  });
  expect((await get()).availability).toContainEqual({
    days: ["Monday"],
    startTime: "18:10",
    endTime: "18:50",
  });
  const phone = await visit(375, 800, "America/Los_Angeles", "light", true);
  try {
    await phone.goto(url + "/availability");
    await label(phone, "Select schedule").selectOption(id);
    await button(phone, "Week").tap();
    const block = phone.locator('[data-grid-day="Sunday"] .av-hours-block');
    await expect(block).toContainText("11:07");
    await shot(phone, "hours-phone");
    await block.tap();
    const modal = phone.getByRole("dialog");
    await expect(label(modal, "Start time")).toHaveValue("11:07");
    await button(modal, "Remove hours").tap();
    await expect(block).toHaveCount(0);
    expect((await get()).availability).toHaveLength(8);
    await button(phone, "Save schedule").tap();
    await expect(button(phone, "Saved")).toBeVisible();
    expect((await get()).availability).toHaveLength(7);
    if (phone.context().browser().browserType().name() === "chromium") {
      const draw = button(phone, "Draw by touch");
      await draw.tap();
      const col = phone.locator('[data-grid-day="Sunday"]');
      const grid = phone.getByRole("region", { name: "Weekly availability" });
      await grid.evaluate((el) => {
        el.scrollIntoView({ block: "center", behavior: "instant" });
        el.scrollLeft = 0;
        el.scrollTop = 450;
      });
      await col.evaluate((el) =>
        el.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" }),
      );
      await grid.evaluate((el) => {
        el.scrollIntoView({ block: "center", behavior: "instant" });
        el.scrollTop = 450;
      });
      const pos = await col.boundingBox();
      const c = await phone.context().newCDPSession(phone);
      const send = (type, t) =>
        c.send("Input.dispatchTouchEvent", {
          type,
          touchPoints:
            type === "touchEnd"
              ? []
              : [{ x: pos.x + pos.width / 2, y: pos.y + (t * pos.height) / 1440, id: 1 }],
        });
      await send("touchStart", 660);
      await send("touchMove", 705);
      await send("touchMove", 750);
      await expect(col.locator(".av-destination")).toHaveCount(1);
      await send("touchEnd", 750);
      await expect(block).toContainText("11:00");
      await c.detach();
      await button(phone, "Finish drawing").tap();
      await button(phone, "Undo").tap();
      await expect(block).toHaveCount(0);
      expect((await get()).availability).toHaveLength(7);
    }
    await button(phone, "Use dates only").tap();
    await button(phone, "Add hours on Sunday").tap();
    await label(modal, "Start time").fill("21:05");
    await label(modal, "End time").fill("23:59");
    await button(modal, "Apply hours").tap();
    await button(phone, "List").tap();
    await button(phone, "Week").tap();
    const wrap = phone.getByRole("region", { name: "Weekly availability" });
    expect(await wrap.evaluate((el) => el.scrollTop)).toBeGreaterThan(650);
  } finally {
    await phone.context().close();
  }
  console.log(
    "Passed drawing, resizing, moving, canceling, overlapping, undo, exact-minute editing, copying and saving weekly hours.",
  );
}
