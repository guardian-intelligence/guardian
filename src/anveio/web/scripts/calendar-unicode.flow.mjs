import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function unicodeFlow({ url, hostPage: h, visit, label, button, shot, output }) {
  const page = await visit(320, 720, "Asia/Dhaka", "light", true);
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const start = new Date(Date.now() + 1366 * 86400000);
  start.setUTCHours(11, 18, 0, 0);
  try {
    const host = "শোভা রহমান";
    const name = "Zoë 🌿 東京 漢字";
    const prefix = "Calendar · ".repeat(45);
    const first = prefix.slice(0, 499 - name.length);
    const title = "পরিকল্পনা · 計画";
    const invite = await h.request.post(api + "invites", {
      headers,
      data: {
        title,
        organizerName: host,
        timeZone: "UTC",
        options: [start.toISOString()],
        lengthInMinutes: 25,
        customName: first + "{Scheduler}",
      },
    });
    expect(invite.status(), await invite.text()).toBe(201);
    const { id } = (await invite.json()).data;
    await page.goto(url + "/i/" + id);
    await page.locator(".av-slot").first().tap();
    const fullName = name + "👩🏽‍💻";
    await label(page, "Your name *").fill(fullName);
    await label(page, "Email address *").fill("international@example.test");
    await button(page, "Confirm").tap();
    const booked = page.getByRole("heading", { name: "You’re booked" });
    await expect(booked).toBeVisible();
    const receipt = page.locator(".av-receipt");
    await expect(receipt).toContainText(host);
    await expect(receipt).toContainText(fullName);
    const expected = first + name;
    expect(expected.length).toBe(499);
    await expect(receipt.locator("strong").first()).toHaveText(expected);
    await shot(page, "unicode-receipt");
    await page.reload();
    await expect(booked).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Calendar file" }).click();
    const file = await download;
    const path = output + "/international.ics";
    await file.saveAs(path);
    const check = (text) => {
      expect(text).not.toContain("\uFFFD");
      const lines = text.split("\r\n");
      expect(lines.every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
      expect(text.replaceAll("\r\n ", "")).toContain("SUMMARY:" + expected + "\r\n");
    };
    check(await readFile(path, "utf8"));
    const result = await h.request.get(api + "invites/" + id + "/status", { headers });
    const status = (await result.json()).data;
    const res = await h.request.get(api + "bookings/" + status.booking.uid + "/calendar-links", {
      headers,
    });
    expect(res.status()).toBe(200);
    check(decodeURIComponent((await res.json()).data.ics.split(",")[1]));
    console.log(
      "Passed long multilingual title, unsplit emoji, mobile confirmation, reload and both calendar downloads.",
    );
  } finally {
    await page.context().close();
  }
}
