import { it, expect, describe } from "vitest";
import { PhotonImage } from "@cf-wasm/photon/node";
import { imageSize } from "image-size";
function img(width = 64, height = 31, type = "png") {
  const pixels = new Uint8Array(width * height * 4).fill(255);
  const photo = new PhotonImage(pixels, width, height);
  try {
    return type === "png"
      ? photo.get_bytes()
      : type === "jpeg"
        ? photo.get_bytes_jpeg(85)
        : photo.get_bytes_webp();
  } finally {
    photo.free();
  }
}
function upload(bytes = img(), type = "image/png", name = "file") {
  const form = new FormData();
  form.append(name, new Blob([bytes], { type }), "private-name.png");
  return form;
}
const imagePath = (url) => url.replace("/calendar/api/v2/", "");
const details = (first) => ({
  title: "People",
  startTime: first,
  endTime: "2027-01-04T20:00:00Z",
  timeZone: "UTC",
});
const address = (bytes = img(48, 48), mime = "png") =>
  "data:image/" + mime + ";base64," + Buffer.from(bytes).toString("base64");
export async function mediaPostgres({ a, b, ok, call, first }) {
  const e = await ok("!events", "POST", details(first), {}, a);
  const base = "!events/" + e.id,
    route = base + "/cover-image";
  const results = await Promise.all(
    [a, b].map((env) => call(route, "POST", upload(), { "if-match": "1" }, env)),
  );
  expect(results.filter((x) => x.ok)).toHaveLength(1);
  expect(results.filter((x) => x.status === 412)).toHaveLength(1);
  const saved = (await ok(base, "GET", undefined, {}, b)).cover.coverImageUrl;
  const id = saved.split("/").at(-1);
  expect((await call("!" + imagePath(saved), "GET", undefined, {}, a)).ok).toBeTruthy();
  expect(imageSize(await b.store.media(id)).width).toEqual(64);
  await ok(base, "DELETE", undefined, {}, a);
  expect(await b.store.media(id)).toBeUndefined();
  const photos = await Promise.all(
    [a, b].map((env, i) =>
      call(
        "!me",
        "PATCH",
        {
          previousAvatarUrl: null,
          avatarUrl: address(img(32 + i, 32)),
        },
        {},
        env,
      ),
    ),
  );
  expect(photos.map((p) => p.status).sort((a, b) => a - b)).toEqual([200, 412]);
  const { avatarUrl } = await ok("!me", "GET", undefined, {}, b);
  const key = avatarUrl.split("/").at(-1);
  expect(await a.store.media(key)).toBeDefined();
  await ok("!me", "PATCH", { previousAvatarUrl: avatarUrl, avatarUrl: null }, {}, a);
  expect(await b.store.media(key)).toBeUndefined();
}
export default function imageCases({ ok, post, call, first, makeInvite, event }) {
  describe("profile photo", () => {
    const patch = (avatarUrl, previousAvatarUrl = null) =>
      ok("!me", "PATCH", { avatarUrl, previousAvatarUrl });
    it("publishes only a normalized local image with the personal name and removes earlier copies", async () => {
      const f = await patch(address(img(1024, 512)));
      const link = await post("!event-types", { ...event, slug: "portrait" });
      const own = await makeInvite({ organizerName: f.name });
      const alias = await makeInvite({
        organizerName: "Separate studio",
        options: ["2027-01-07T12:00:00Z"],
      });
      const url = f.avatarUrl,
        path = imagePath(url);
      expect(url).toMatch(/^\/calendar\/api\/v2\/profile-images\/[a-z0-9-]+$/);
      const result = await call(path);
      expect(result.headers.get("content-type")).toBe("image/webp");
      expect(result.headers.get("cache-control")).toContain("no-store");
      expect(result.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(imageSize(new Uint8Array(await result.arrayBuffer()))).toMatchObject({
        width: 512,
        height: 256,
        type: "webp",
      });
      expect((await call(path.replace("profile-images", "event-media"))).status).toBe(404);
      for (const data of [
        await ok("public/anveio"),
        await ok("public/anveio/" + link.slug),
        await ok("i/" + own.id),
      ]) {
        expect(data.avatarUrl).toBe(url);
        expect(JSON.stringify(data)).not.toContain("data:image");
      }
      expect(await ok("i/" + alias.id)).not.toHaveProperty("avatarUrl");
      expect((await ok("!me", "PATCH", { bio: "New profile text" })).avatarUrl).toBe(url);
      const replacement = await patch(address(img(64, 64, "jpeg"), "jpeg"), url);
      expect((await call(path)).status).toBe(404);
      const body = { previousAvatarUrl: url, avatarUrl: null };
      expect((await call("!me", "PATCH", body)).status).toBe(412);
      expect((await ok("public/anveio")).avatarUrl).toBe(replacement.avatarUrl);
      await patch(null, replacement.avatarUrl);
      expect(await ok("i/" + own.id)).not.toHaveProperty("avatarUrl");
      expect((await call(imagePath(replacement.avatarUrl))).status).toBe(404);
    });
    it("rejects arbitrary media and stale edits and never persists a failed update", async () => {
      expect(
        (await call("me", "PATCH", { avatarUrl: "data:image/png;base64,corrupt" })).status,
      ).toBe(401);
      const f = await patch(address(img(32, 32, "webp"), "webp"));
      const previousAvatarUrl = f.avatarUrl;
      const send = (avatarUrl, extra = {}) =>
        call("!me", "PATCH", { avatarUrl, previousAvatarUrl, ...extra });
      for (const source of [
        "https://example.test/picture.jpg",
        "//anveio.com/other",
        "data:image/svg+xml;base64,PHN2Zy8+",
        "data:image/jpeg;base64,VGVzdA==",
        address(img(), "webp"),
        address(img(2049, 1)),
        "/calendar/api/v2/profile-images/" + crypto.randomUUID(),
      ]) {
        expect((await send(source)).status).toBe(422);
      }
      expect((await send(address(new Uint8Array(41 * 1024)))).status).toBe(413);
      expect((await send(address(), { name: "" })).status).toBe(422);
      expect((await send(address(), { previousAvatarUrl: null })).status).toBe(412);
      expect((await call("!me", "PATCH", { avatarUrl: null })).status).toBe(412);
      expect(await ok("!me")).toEqual(f);
      expect((await call(imagePath(previousAvatarUrl))).ok).toBe(true);
    });
  });
  const create = () => post("!events", details(first));
  describe("event pictures", () => {
    it("limits multipart images before decoding, normalizes the cover, and retires old media", async () => {
      const e = await create(),
        base = "!events/" + e.id;
      const path = base + "/cover-image",
        avatar = base + "/person-avatar";
      expect((await call(path.slice(1), "POST", upload())).status).toBe(401);
      expect((await call(path, "POST", {})).status).toBe(415);
      expect((await call(avatar, "POST", upload(new Uint8Array(2 * 1024 * 1024 + 1)))).status).toBe(
        413,
      );
      for (const body of [
        upload(img(2049, 1)),
        upload(img(), "image/jpeg"),
        upload(new TextEncoder().encode("<svg/>")),
        upload(img(), "image/png", "cover"),
      ]) {
        expect((await call(avatar, "POST", body)).status).toBe(422);
      }
      const cover = await post(path, upload());
      expect(cover).toMatchObject({ coverImageWidth: 64, coverImageHeight: 31 });
      const saved = imagePath(cover.coverImageUrl);
      expect((await call(saved)).status).toBe(404);
      const image = await call("!" + saved);
      expect(image.headers.get("content-type")).toBe("image/webp");
      expect(image.headers.get("x-content-type-options")).toBe("nosniff");
      expect(imageSize(new Uint8Array(await image.arrayBuffer()))).toMatchObject({
        width: 64,
        height: 31,
        type: "webp",
      });
      expect((await call(path, "POST", upload(), { "if-match": "1" })).status).toBe(412);
      expect((await call("!" + saved)).ok).toBeTruthy();
      const newer = await post(path, upload(img(2400, 75, "jpeg"), "image/jpeg"));
      expect(newer.coverImageWidth).toBe(1920);
      expect((await call("!" + saved)).status).toBe(404);
      await post(base + "/publish", {});
      const url = imagePath(newer.coverImageUrl);
      expect((await call(url)).ok).toBeTruthy();
      expect((await ok("e/people")).cover).toEqual(newer);
      await ok(path, "DELETE");
      expect((await call("!" + url)).status).toBe(404);
      expect((await ok("e/people")).cover).toBeUndefined();
    });
    it("publishes only referenced photos from the same event, with safe lineup and agenda links", async () => {
      const e = await create(),
        base = "!events/" + e.id,
        avatar = base + "/person-avatar";
      const item = await post(avatar, upload(img(23, 32, "webp"), "image/webp"));
      const url = imagePath(item.avatarUrl),
        remove = avatar + "/" + url.split("/").at(-1);
      expect((await ok(base)).version).toBe(1);
      const person = {
        name: "Sara",
        role: "Speaker",
        ...item,
        links: [{ url: "https://example.test/" }],
        media: [{ url: "https://example.test/show", label: "Exhibit" }],
      };
      const data = {
        lineup: { people: [person] },
        liveStreams: [{ url: "https://example.test/live" }],
        background: { effect: "tide", colors: ["#096326", "#089821", "#09ab43"] },
      };
      expect(
        (await call("!events", "POST", { ...details(first), ...data, title: "Other" })).status,
      ).toBe(422);
      for (const fields of [
        { lineup: { people: [{ ...person, avatarUrl: "https://example.test/other.png" }] } },
        { liveStreams: [{ url: "javascript:alert()" }] },
        { background: { ...data.background, colors: ["red"] } },
      ])
        expect((await call(base, "PATCH", fields)).status).toBe(422);
      await post(base + "/publish", {});
      expect((await call(url)).status).toBe(404);
      await ok(base, "PATCH", data);
      expect((await call(url)).ok).toBeTruthy();
      expect(await ok("e/people")).toMatchObject(data);
      await ok(base, "PATCH", {
        lineup: null,
        schedule: [{ content: "Doors", timeLabel: "10am", people: [person] }],
      });
      expect((await call(remove, "DELETE")).status).toBe(409);
      await ok(base, "PATCH", { schedule: [] });
      expect((await call(url)).status).toBe(404);
      await ok(remove, "DELETE");
      expect((await call("!" + url)).status).toBe(404);
    });
  });
}
