import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { PhotonImage } from "@cf-wasm/photon/node";
import { decodeQR } from "qr/decode.js";

function read(bytes, large) {
  const image = PhotonImage.new_from_byteslice(bytes);
  try {
    const width = image.get_width(),
      height = image.get_height();
    // Browser screenshots round a centered boundary outward to whole pixels.
    expect(Math.abs(width - height)).toBeLessThanOrEqual(large ? 0 : 1);
    if (large) expect(width).toBeGreaterThanOrEqual(900);
    return decodeQR(
      { width, height, data: new Uint8ClampedArray(image.get_raw_pixels()) },
      { effort: 8, timeLimit: 500 },
    );
  } finally {
    image.free();
  }
}

export async function qrFlow({ hostPage: h, visit, url, button, label, shot, output }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const phone = await visit(360, 780, "Asia/Kathmandu", "light", true);
  const guest = await visit(412, 853, "Europe/Berlin", "dark", true);
  const start = new Date(Date.now() + 1203 * 86400000);
  start.setUTCHours(17, 15, 0, 0);
  const dialog = (page) => page.getByRole("dialog", { name: "Booking QR code" });
  const check = async (page, expected, kind) => {
    const box = dialog(page);
    await expect(box.getByText(/Local preview only/)).toBeVisible();
    await expect(box.getByText(expected, { exact: true })).toBeVisible();
    const pixels = await box
      .getByRole("img", { name: "Booking QR code" })
      .screenshot({ path: output + "/qr-" + kind + "-screen.png" });
    expect(read(pixels, false)).toBe(expected);
    await shot(page, "share-" + kind + "-code");
    const download = page.waitForEvent("download");
    await box.getByRole("link", { name: "Download PNG" }).click();
    const png = await download;
    expect(png.suggestedFilename()).toBe("anveio-booking.png");
    const path = output + "/qr-" + kind + ".png";
    await png.saveAs(path);
    const address = read(await readFile(path), true);
    expect(address).toBe(expected);
    return address;
  };
  try {
    const saved = await h.request.post(api + "invites", {
      headers,
      data: {
        title: "Private discussion",
        timeZone: "UTC",
        lengthInMinutes: 25,
        options: [start.toISOString()],
        holdOptions: true,
      },
    });
    expect(saved.status()).toBe(201);
    const { id } = (await saved.json()).data;
    await phone.goto(url + "/invitation/" + id + "?email=private%40example.test#stay-private");
    await button(phone, "QR code").tap();
    const address = await check(phone, url + "/i/" + id, "invite");
    await guest.goto(address);
    await guest.locator(".av-slot").first().tap();
    await label(guest, "Your name *").fill("Alex");
    await label(guest, "Email address *").fill("alex@example.test");
    await button(guest, "Confirm").tap();
    await expect(guest.getByRole("heading", { name: "You’re booked" })).toBeVisible();
    await phone.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(phone.getByRole("heading", { name: "Meeting confirmed" })).toBeVisible();
    await expect(dialog(phone)).toHaveCount(0);
    await expect(button(phone, "QR code")).toHaveCount(0);

    const { username } = (await (await h.request.get(api + "me", { headers })).json()).data;
    const profile = url + "/p/" + username;
    const title = "Brief conversation";
    const link = await h.request.post(api + "event-types", {
      headers,
      data: { title, slug: "brief-conversation", lengthInMinutes: 15 },
    });
    expect(link.status()).toBe(201);
    await h.goto(url + "/links");
    await button(h, "Options for " + title).click();
    await button(h, "QR code").click();
    await guest.goto(await check(h, profile + "/brief-conversation", "link"));
    await expect(guest.getByRole("heading", { name: title })).toBeVisible();
    await button(dialog(h), "Close").click();
    await expect(button(h, "QR code")).toBeVisible();
    await h.goto(url + "/settings");
    await button(h, "Profile QR code").click();
    await guest.goto(await check(h, profile, "profile"));
    await expect(guest.getByText(title, { exact: true })).toBeVisible();
    await h.keyboard.press("Escape");
    await expect(dialog(h)).toHaveCount(0);
    await h.locator(".av-prefix input").first().fill("temporary-name");
    await expect(button(h, "Profile QR code")).toHaveCount(0);
    console.log(
      "Passed QR codes for invitations, reusable links and profiles, display + PNG decoding and mobile booking.",
    );
  } finally {
    await guest.context().close();
    await phone.context().close();
  }
}
