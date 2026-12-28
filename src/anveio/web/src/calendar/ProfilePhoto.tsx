import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Avatar, ErrorLine, Modal } from "./ui";

export type PhotoChange = { avatarUrl: string | null; previousAvatarUrl: string | null };
const maxSize = 40 * 1024;
const edge = 256;

async function read(file: File) {
  if (!file.size || file.size > 8 * 1024 * 1024) throw new Error("Choose a photo up to 8 MB.");
  // Inspect the raster format and bound the dimensions before decoding it.
  const { imageSize } = await import("image-size");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let info;
  try {
    info = imageSize(bytes);
  } catch {
    throw new Error("Choose a JPEG, PNG or WebP photo.");
  }
  const { width, height, type } = info;
  if (
    !type ||
    !["jpg", "png", "webp"].includes(type) ||
    file.type !== "image/" + (type === "jpg" ? "jpeg" : type)
  )
    throw new Error("Choose a JPEG, PNG or WebP photo.");
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216)
    throw new Error("Choose a photo up to 16 megapixels and 8,192 pixels on each side.");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("This photo could not be opened.");
  }
}
function encode(canvas: HTMLCanvasElement) {
  // Keep a lossless image for small files and logos. Avoid transmitting
  // filenames, metadata, or any pixels outside the selected square.
  const png = canvas.toDataURL("image/png");
  if (png.startsWith("data:image/png;") && png.length < (maxSize * 4) / 3) return png;
  const copy = document.createElement("canvas");
  copy.height = copy.width = edge;
  const ctx = copy.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, edge, edge);
  ctx.drawImage(canvas, 0, 0);
  for (const quality of [0.92, 0.82, 0.7, 0.55]) {
    const url = copy.toDataURL("image/jpeg", quality);
    if (url.startsWith("data:image/jpeg;") && url.length < (maxSize * 4) / 3) return url;
  }
  return undefined;
}
function Crop({
  source,
  close,
  select,
}: {
  source: ImageBitmap;
  close: () => void;
  select: (url: string) => void;
}) {
  const [zoom, setZoom] = useState(100);
  const [x, horizontal] = useState(50);
  const [y, vertical] = useState(50);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, report] = useState("");
  const size = (Math.min(source.width, source.height) * 100) / zoom;
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) {
      report("This device could not prepare the photo.");
      return;
    }
    ctx.clearRect(0, 0, edge, edge);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      source,
      ((source.width - size) * x) / 100,
      ((source.height - size) * y) / 100,
      size,
      size,
      0,
      0,
      edge,
      edge,
    );
  }, [x, y, size, source]);
  return (
    <Modal title="Adjust profile photo" close={close}>
      <div className="av-stack av-profile-crop">
        <canvas
          width={edge}
          height={edge}
          ref={canvas}
          aria-label="Selected square photo"
          role="img"
        />
        <small>The whole square is public after saving. Booking pages show it in a circle.</small>
        <label>
          Zoom
          <input
            type="range"
            min={100}
            max={300}
            step={5}
            value={zoom}
            onChange={(e) => setZoom(e.target.valueAsNumber)}
          />
        </label>
        <label>
          Horizontal position
          <input
            type="range"
            disabled={size >= source.width}
            min={0}
            max={100}
            value={x}
            onChange={(e) => horizontal(e.target.valueAsNumber)}
          />
        </label>
        <label>
          Vertical position
          <input
            type="range"
            disabled={size >= source.height}
            min={0}
            max={100}
            value={y}
            onChange={(e) => vertical(e.target.valueAsNumber)}
          />
        </label>
        <ErrorLine>{error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={!!error}
            onClick={() => {
              const url = canvas.current && encode(canvas.current);
              if (url) select(url);
              else report("The selected crop could not be saved. Choose another photo.");
            }}
          >
            Use photo
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function ProfilePhoto({
  name,
  url,
  draft,
  change,
  saving,
}: {
  name: string;
  url: string | undefined;
  draft: PhotoChange | undefined;
  change: (v: PhotoChange | undefined) => void;
  saving: boolean;
}) {
  const [source, show] = useState<ImageBitmap>();
  const [pending, setPending] = useState(false);
  const [error, report] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => () => source?.close(), [source]);
  const disabled = pending || saving;
  const selected = draft ? draft.avatarUrl : url;
  const update = (avatarUrl: string | null) => {
    change(
      avatarUrl === (url ?? null)
        ? undefined
        : { avatarUrl, previousAvatarUrl: draft ? draft.previousAvatarUrl : (url ?? null) },
    );
    report("");
    show(undefined);
  };
  return (
    <div className="av-profile-photo">
      <Avatar name={name} url={selected ?? undefined} />
      <div className="av-stack">
        <div className="av-actions">
          <input
            type="file"
            hidden
            ref={file}
            aria-label="Choose profile photo"
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              const input = e.currentTarget;
              const photo = input.files?.[0];
              input.value = "";
              if (!photo) return;
              report("");
              setPending(true);
              try {
                show(await read(photo));
              } catch (err) {
                report(err instanceof Error ? err.message : "This file could not be opened.");
              } finally {
                setPending(false);
              }
            }}
          />
          <button type="button" disabled={disabled} onClick={() => file.current?.click()}>
            <Camera />
            {pending ? "Opening…" : selected ? "Change photo" : "Add photo"}
          </button>
          {selected && (
            <button
              className="quiet"
              type="button"
              disabled={disabled}
              onClick={() => update(null)}
            >
              Remove photo
            </button>
          )}
          {draft && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                change(undefined);
                report("");
              }}
            >
              Undo
            </button>
          )}
        </div>
        <small>
          {draft
            ? "Save changes to update your public photo."
            : "Visible on your profile and personal booking pages that use your display name."}
        </small>
        <ErrorLine>{error}</ErrorLine>
      </div>
      {source && <Crop source={source} close={() => show(undefined)} select={update} />}
    </div>
  );
}
