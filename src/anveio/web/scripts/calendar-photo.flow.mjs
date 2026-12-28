import { expect } from "@playwright/test";

export async function photoFlow({ url, hostPage: h, visit, button, label, shot }) {
  const api = url + "/api/v2/";
  const headers = { "x-anveio-workspace": "local" };
  const current = async () => (await (await h.request.get(api + "me", { headers })).json()).data;
  const initial = await current();
  expect(initial.avatarUrl).toBeUndefined();
  const directory = url + "/p/" + initial.username;
  const mobile = await visit(360, 780, "Asia/Kathmandu", "light", true);
  const dialog = (p) => p.getByRole("dialog", { name: "Adjust profile photo" });
  const file = (p) => p.locator("input[aria-label='Choose profile photo']");
  const avatar = (p) => p.locator(".av-profile-photo .av-avatar img");
  const saved = (p) => expect(button(p, "Saved")).toBeVisible();
  const open = (p) => p.goto(url + "/settings");
  const checkImage = async (target, path) => {
    await expect(target).toHaveAttribute("src", path);
    await expect(target).toHaveJSProperty("naturalWidth", 256);
  };
  try {
    await open(h);
    await open(mobile);
    await expect(button(mobile, "Add photo")).toBeVisible();
    const source = await h.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 400;
      const g = canvas.getContext("2d");
      g.fillStyle = "#064738";
      g.fillRect(0, 0, 640, 400);
      g.fillStyle = "#b4f5d0";
      g.beginPath();
      g.arc(302, 147, 60, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(302, 381, 139, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#096a53";
      g.fillRect(505, 0, 135, 400);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    const valid = {
      name: "private-example.png",
      mimeType: "image/png",
      buffer: Buffer.from(source, "base64"),
    };
    await file(h).setInputFiles({ ...valid, buffer: Buffer.from("not an image") });
    await expect(h.getByText("Choose a JPEG, PNG or WebP photo.")).toBeVisible();
    await file(h).setInputFiles(valid);
    await expect(dialog(h)).toBeVisible();
    await expect(label(h, "Vertical position")).toBeDisabled();
    await label(h, "Zoom").press("ArrowRight");
    await expect(label(h, "Vertical position")).toBeEnabled();
    await label(h, "Horizontal position").press("ArrowLeft");
    await shot(h, "profile-photo");
    await button(dialog(h), "Cancel").click();
    await expect(avatar(h)).toHaveCount(0);
    await file(mobile).setInputFiles(valid);
    await expect(dialog(mobile)).toBeVisible();
    await shot(mobile, "photo-phone");
    await button(dialog(mobile), "Use photo").tap();
    await expect(avatar(mobile)).toHaveJSProperty("naturalWidth", 256);
    expect((await current()).avatarUrl).toBeUndefined();
    await file(h).setInputFiles(valid);
    await expect(dialog(h)).toBeVisible();
    await button(dialog(h), "Use photo").click();
    await expect(avatar(h)).toHaveJSProperty("naturalWidth", 256);
    const patch = h.waitForRequest((r) => r.url() === api + "me" && r.method() === "PATCH");
    await button(h, "Save changes").click();
    await saved(h);
    expect((await patch).postData()).not.toContain(valid.name);
    const photo = (await current()).avatarUrl;
    expect(photo).toContain("/calendar/api/v2/profile-images/");
    await checkImage(avatar(h), photo);
    await expect(h.getByRole("link", { name: /^Your profile · / })).toBeVisible();
    await button(mobile, "Save changes").tap();
    await expect(mobile.getByText(/Your profile photo changed/)).toBeVisible();
    await mobile.goto(directory);
    await checkImage(mobile.locator(".av-directory > .av-avatar img"), photo);
    const when = new Date(Date.now() + 1012 * 86400000);
    when.setUTCHours(8, 13, 0, 0);
    const result = await h.request.post(api + "invites", {
      headers,
      data: {
        title: "Catch up",
        lengthInMinutes: 20,
        timeZone: "UTC",
        options: [when.toISOString()],
        organizerName: initial.name,
      },
    });
    expect(result.status()).toBe(201);
    const { id } = (await result.json()).data;
    await mobile.goto(url + "/i/" + id);
    await checkImage(mobile.locator(".av-booker .av-avatar img"), photo);
    await shot(mobile, "photo-booking");
    await h.goto(url);
    await label(h, "Meeting title").fill("Quick coffee");
    await h.locator(".av-time-list .av-scroll button:enabled").first().click();
    await button(h, "Preview invite").click();
    await checkImage(h.locator(".av-guest-preview .av-avatar img"), photo);
    await h.keyboard.press("Escape");
    await label(h, "Organizer").fill("Alternate name");
    await button(h, "Preview invite").click();
    await expect(h.locator(".av-guest-preview .av-avatar")).toHaveText("AN");
    await expect(h.locator(".av-guest-preview .av-avatar img")).toHaveCount(0);
    await open(h);
    await button(h, "Remove photo").click();
    await expect(avatar(h)).toHaveCount(0);
    await button(h, "Undo").click();
    await checkImage(avatar(h), photo);
    await expect(h.getByRole("link", { name: /^Your profile · / })).toBeVisible();
    await button(h, "Remove photo").click();
    await button(h, "Save changes").click();
    await saved(h);
    expect((await h.request.get(new URL(photo, url).href)).status()).toBe(404);
    await mobile.reload();
    await expect(mobile.locator(".av-slot")).toBeVisible();
    await expect(mobile.locator(".av-booker .av-avatar img")).toHaveCount(0);
  } finally {
    await mobile.context().close();
  }
  console.log(
    "Passed optional organizer photo, private crop, preview, alternate name, two-device conflict, public display and removal.",
  );
}
