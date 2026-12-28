import type { PhotonImage } from "@cf-wasm/photon/node";
import { imageSize } from "image-size";
import { type CalendarState } from "./model";
import { eventMediaPath, type EventMedia, type Gathering } from "./eventModel";
import { checkVersion, unknown, type Call } from "./request";
import { CalendarError, conflict, fail, invalid, requireValue } from "./errors";
import { iso } from "./time";

const MiB = 1024 * 1024;
export const maxUpload = (kind: EventMedia["kind"]) => (kind === "cover" ? 10 : 2) * MiB;
export interface Upload {
  id: string;
  bytes: Uint8Array;
  kind: EventMedia["kind"];
  width: number;
  height: number;
}

function orient(image: PhotonImage, orientation: number, Image: typeof PhotonImage) {
  if (orientation < 2 || orientation > 8) return image;
  const w = image.get_width(),
    h = image.get_height(),
    swap = orientation >= 5;
  // EXIF's mirrored and rotated orientations are orthogonal pixel mappings.
  const source = image.get_raw_pixels(),
    pixels = new Uint8Array(source.length);
  const reverseX = [2, 3, 7, 8].includes(orientation),
    reverseY = [3, 4, 6, 7].includes(orientation);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const col = reverseX ? w - 1 - x : x,
        row = reverseY ? h - 1 - y : y;
      const j = (swap ? col * h + row : row * w + col) * 4,
        i = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) pixels[j + c] = source[i + c]!;
    }
  return new Image(pixels, swap ? h : w, swap ? w : h);
}
async function raster(raw: Uint8Array, mime: string, kind: EventMedia["kind"]) {
  // Limit decoded pixels before initializing the codec. Re-encode the pixels
  // so ancillary chunks, original filenames and photo metadata never persist.
  const header = imageSize(raw);
  const { width, height, type } = header;
  const format = type === "jpg" ? "jpeg" : type;
  if (!["jpeg", "png", "webp"].includes(format ?? "") || mime !== "image/" + format)
    invalid("Choose a JPEG, PNG or WebP image.");
  const max = kind === "avatar" ? 2048 : 8192;
  if (!width || !height || width > max || height > max || width * height > 16777216)
    invalid(
      kind === "avatar"
        ? "Photos can be up to 2048 pixels per side."
        : "Choose a cover up to 16 megapixels and 8192 pixels per side.",
    );
  const { PhotonImage, SamplingFilter, resize } = await import("@cf-wasm/photon/node");
  const image = PhotonImage.new_from_byteslice(raw);
  let scaled = image,
    final = image;
  try {
    if (image.get_width() !== width || image.get_height() !== height)
      invalid("Check the image dimensions.");
    const factor = (kind === "avatar" ? 512 : 1920) / Math.max(width, height);
    if (factor < 1)
      scaled = resize(
        image,
        Math.max(1, Math.round(width * factor)),
        Math.max(1, Math.round(height * factor)),
        SamplingFilter.Triangle,
      );
    final = orient(scaled, header.orientation ?? 1, PhotonImage);
    const bytes = final.get_bytes_webp();
    return {
      id: crypto.randomUUID(),
      kind,
      width: final.get_width(),
      height: final.get_height(),
      bytes,
    };
  } finally {
    if (final !== image && final !== scaled) final.free();
    if (scaled !== image) scaled.free();
    image.free();
  }
}
export async function decodeUpload(
  type: string,
  raw: Uint8Array<ArrayBuffer>,
  kind: EventMedia["kind"],
): Promise<Upload> {
  if (!type.toLowerCase().startsWith("multipart/form-data;"))
    fail(415, "content_type", "Upload an image in the file field.");
  const data = await new Response(raw, { headers: { "content-type": type } })
    .formData()
    .catch(() => invalid("Check the image upload."));
  const file = data.get("file");
  if (!file || typeof file === "string" || Array.from(data.keys()).length !== 1)
    invalid("Attach exactly one image as file.");
  if (!file.size || file.size > maxUpload(kind)) fail(413, "too_large", "Check the image size.");
  return decodeRaster(new Uint8Array(await file.arrayBuffer()), file.type, kind);
}

async function decodeRaster(bytes: Uint8Array, mime: string, kind: EventMedia["kind"]) {
  try {
    return await raster(bytes, mime, kind);
  } catch (error) {
    if (error instanceof CalendarError) throw error;
    return invalid("The image could not be decoded. Choose a JPEG, PNG or WebP image.");
  }
}
function avatarUrls(e: Gathering) {
  return new Set(
    [...(e.lineup?.people ?? []), ...e.schedule.flatMap((x) => x.people ?? [])].flatMap((p) =>
      p.avatarUrl ? [p.avatarUrl] : [],
    ),
  );
}
export function validateImages(s: CalendarState, e: Gathering) {
  const valid = new Set(
    s.eventMedia
      .filter((x) => x.eventId === e.id && x.kind === "avatar")
      .map((x) => eventMediaPath(x.id)),
  );
  for (const url of avatarUrls(e))
    if (!valid.has(url)) invalid("Upload a speaker photo to this event first.");
}
export function checkMedia(s: CalendarState, id: string, owner: boolean) {
  const item = requireValue(s.eventMedia.find((x) => x.id === id));
  const e = requireValue(s.gatherings.find((e) => e.id === item.eventId));
  if (owner) return;
  const path = eventMediaPath(item.id);
  if (
    e.state !== "published" ||
    !(item.kind === "cover" ? e.cover?.coverImageUrl === path : avatarUrls(e).has(path))
  )
    return unknown();
}
export function eventImage(
  s: CalendarState,
  req: Call,
  e: Gathering,
  record: (action: string) => void,
) {
  if (req.parts.length !== 3) return unknown();
  const type = req.parts[2],
    image = req.upload;
  checkVersion(req, e.version);
  if (type === "person-avatar" && req.method === "GET") {
    const used = avatarUrls(e);
    return s.eventMedia
      .filter((x) => x.eventId === e.id && x.kind === "avatar")
      .map((x) => ({
        id: x.id,
        avatarUrl: eventMediaPath(x.id),
        attached: used.has(eventMediaPath(x.id)),
      }));
  }
  if (e.state === "cancelled") conflict("This event is cancelled.");
  if (type === "cover-image" && req.method === "DELETE") {
    s.eventMedia = s.eventMedia.filter((x) => x.eventId !== e.id || x.kind !== "cover");
    if (e.cover) {
      delete e.cover;
      record("cover_removed");
    }
    return { id: e.id };
  }
  if (!image || req.method !== "POST") return unknown();
  const { id, width, height, kind, bytes } = image;
  const asset = {
    id,
    width,
    height,
    kind,
    size: bytes.byteLength,
    eventId: e.id,
    createdAt: iso(req.now),
  };
  if (kind === "cover") {
    s.eventMedia = s.eventMedia.filter((x) => x.eventId !== e.id || x.kind !== "cover");
    s.eventMedia.push(asset);
    e.cover = {
      coverImageUrl: eventMediaPath(id),
      coverImageWidth: width,
      coverImageHeight: height,
    };
    record("cover_uploaded");
    return e.cover;
  }
  if (s.eventMedia.filter((x) => x.eventId === e.id && x.kind === "avatar").length >= 100)
    invalid("Remove unused speaker photos before uploading more.");
  s.eventMedia.push(asset);
  return { avatarUrl: eventMediaPath(id) };
}
export function removeUnusedPhoto(s: CalendarState, e: Gathering, id: string) {
  const photo = requireValue(
    s.eventMedia.find((x) => x.id === id && x.kind === "avatar" && x.eventId === e.id),
  );
  if (avatarUrls(e).has(eventMediaPath(id)))
    conflict("Remove the speaker photo from the event first.");
  s.eventMedia = s.eventMedia.filter((x) => x !== photo);
  return { id };
}

export async function decodeProfileImage(uri: string) {
  const parts = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(uri);
  if (!parts) return invalid("Use a JPEG, PNG or WebP data URL for your profile photo.");
  const bytes = Buffer.from(parts[2]!, "base64");
  if (bytes.length > 40960) fail(413, "too_large", "Choose a profile photo up to 40 KiB.");
  if (bytes.toString("base64") !== parts[2]) return invalid("Check the profile photo encoding.");
  return decodeRaster(bytes, parts[1]!, "avatar");
}
