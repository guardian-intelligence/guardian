import { useEffect, useState } from "react";
import { Download, QrCode } from "lucide-react";
import { absolute, local } from "./client";
import { CopyButton, ErrorLine, Modal } from "./ui";
import { privatePath, profilePath } from "./model";

// Build only a booking URL. Refuse arbitrary text, query parameters,
// fragments, control pages and private receipts.
export type ShareTarget = { invitation: string } | { profile: string; slug?: string };
export function bookingAddress(target: ShareTarget) {
  if ("invitation" in target) {
    if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(target.invitation)) return;
    return privatePath(target.invitation);
  }
  const safe = (s: string) => s.length <= 70 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
  if (!safe(target.profile) || (target.slug !== undefined && !safe(target.slug))) return;
  return profilePath(target.profile) + (target.slug ? "/" + target.slug : "");
}
async function render(url: string) {
  const { encodeQR } = await import("qr");
  const matrix = encodeQR(url, "raw", { ecc: "quartile", border: 4 });
  const canvas = document.createElement("canvas");
  // Use an integer number of pixels for each module and keep the
  // white four-module margin intact in the exported image.
  const unit = Math.ceil(900 / matrix.length);
  canvas.width = canvas.height = unit * matrix.length;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error();
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#101817";
  matrix.forEach((line, y) =>
    line.forEach((set, x) => {
      if (set) ctx.fillRect(x * unit, y * unit, unit, unit);
    }),
  );
  return canvas.toDataURL("image/png");
}

export function LinkCodeDialog({ target, close }: { target: ShareTarget; close: () => void }) {
  const path = bookingAddress(target);
  const url = path ? absolute(path) : "";
  const [photo, show] = useState<{ url: string; src: string }>();
  useEffect(() => {
    let live = true;
    if (url)
      void render(url).then(
        (src) => {
          if (live) show({ url, src });
        },
        () => {
          if (live) show({ url, src: "" });
        },
      );
    return () => {
      live = false;
    };
  }, [url]);
  const image = photo?.url === url ? photo.src : undefined;
  return (
    <Modal title="Booking QR code" close={close}>
      <div className="av-stack av-link-code">
        {local() && (
          <p className="av-local-code">
            Local preview only. This link won’t work on another device.
          </p>
        )}
        {!url || image === "" ? (
          <ErrorLine>Couldn’t prepare a QR code. Use the booking link instead.</ErrorLine>
        ) : image ? (
          <img src={image} alt="Booking QR code" width={264} height={264} />
        ) : (
          <p role="status">Preparing QR code…</p>
        )}
        {url && <strong>{url}</strong>}
        <p>
          {"invitation" in target
            ? "Anyone with this code can choose one of the offered times. The first booking closes the link."
            : "Anyone with this code can open the booking page. Download a new code if you change its address."}
        </p>
        <div className="av-actions">
          {url && <CopyButton text={url} />}
          {image && (
            <a className="av-btn primary" download="anveio-booking.png" href={image}>
              <Download aria-hidden="true" />
              Download PNG
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
export function LinkCodeButton({
  target,
  compact = false,
}: {
  target: ShareTarget;
  compact?: boolean;
}) {
  const [open, show] = useState(false);
  const title = compact ? "QR code" : "Profile QR code";
  return (
    <>
      <button
        type="button"
        aria-label={title}
        title={title}
        className={compact ? "av-icon" : "start"}
        onClick={() => show(true)}
      >
        <QrCode aria-hidden="true" />
        {compact ? <span className="av-code-label">{title}</span> : title}
      </button>
      {open && <LinkCodeDialog target={target} close={() => show(false)} />}
    </>
  );
}
