import { useOwner24HourTime } from "./ownerClock";
import { useMemo, useState } from "react";
import { ScanLine, CircleCheck, ScanQrCode } from "lucide-react";
import { encodeQR } from "qr";
import { is } from "valibot";
import { idSchema } from "./model";
import { manage, useTask } from "./client";
import type { CheckInResult, Gathering } from "./eventModel";
import { clock, rangeLabel } from "./time";
import { Modal, ErrorLine, CopyButton } from "./ui";

// A pass identifies a single registration to the organizer. It never contains
// the private URL, receipt, guest name, email, or location.
const tag = "anveio:check-in:1:";
export function EventPass({ token }: { token: string }) {
  const src = useMemo(() => encodeQR(tag + token, "data-url", { border: 4, scale: 6 }), [token]);
  return (
    <div className="av-pass">
      <img src={src} alt="Event check-in code" width={184} height={184} />
      <strong>Show this at the door</strong>
      <div className="av-actions">
        <a className="av-btn" href={src} download="anveio-pass.gif">
          Save pass
        </a>
        <CopyButton text={tag + token} label="Copy code" />
      </div>
    </div>
  );
}

async function readPhoto(file: File) {
  if (
    !["image/gif", "image/webp", "image/png", "image/jpeg"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error("Choose a PNG, JPG, GIF or WebP image under 8 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { decodeQR } = await import("qr/decode.js");
    return decodeQR(ctx.getImageData(0, 0, canvas.width, canvas.height), {
      effort: 8,
      timeLimit: 300,
    });
  } catch {
    throw new Error("No code found. Try a clearer image or paste the code.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function Door({
  event,
  session,
  refresh,
}: {
  event: Gathering;
  session: string;
  refresh: () => void;
}) {
  const h24 = useOwner24HourTime();
  const [opened, open] = useState(false);
  const [input, set] = useState("");
  const [result, show] = useState<CheckInResult>();
  const task = useTask();
  if (event.state !== "published") return null;
  function submit(file?: File) {
    void task.run(async () => {
      show(undefined);
      const text = (file ? await readPhoto(file) : input).trim();
      const token = text.startsWith(tag) ? text.slice(tag.length) : text;
      if (!is(idSchema, token)) throw new Error("Choose an Anveio check-in code.");
      const value = await manage<CheckInResult>(
        "events/" + event.id + "/check-ins",
        { checkInToken: token, ...(session ? { sessionId: session } : {}) },
        "POST",
      );
      set("");
      show(value);
      refresh();
    });
  }
  const when = event.sessions.find((x) => x.id === (result?.registration.sessionId ?? session));
  return (
    <>
      <button
        onClick={() => {
          open(true);
          show(undefined);
          task.setError("");
          set("");
        }}
      >
        <ScanLine />
        Scan pass
      </button>
      {opened && (
        <Modal title="Check in a guest" close={() => open(false)}>
          <form
            className="av-stack"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <strong>{event.title}</strong>
            <p>
              {when
                ? rangeLabel(when.startTime, when.endTime, event.timeZone, h24)
                : "All event sessions"}
            </p>
            <div className="av-subgroup av-stack">
              <label>
                <span className="av-line">
                  <ScanQrCode />
                  Read a pass image
                </span>
                <input
                  type="file"
                  accept="image/gif,image/png,image/jpeg,image/webp"
                  disabled={task.pending}
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (file) submit(file);
                  }}
                />
              </label>
              <small>The image stays on this device. A valid pass checks in one guest.</small>
            </div>
            <label>
              Scan or paste a code
              <input
                autoFocus
                autoComplete="off"
                spellCheck={false}
                value={input}
                maxLength={256}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <ErrorLine>{task.error}</ErrorLine>
            {result && (
              <div role="status" className="av-subgroup av-stack">
                <strong>{result.registration.name}</strong>
                <div className="av-line">
                  {result.kind === "not_confirmed" ? (
                    "Registration not confirmed"
                  ) : (
                    <>
                      <CircleCheck />
                      {result.kind === "checked_in" ? "Checked in" : "Already checked in"}
                      {result.checkedInAt && " · " + clock(result.checkedInAt, event.timeZone, h24)}
                    </>
                  )}
                </div>
              </div>
            )}
            <div className="av-actions end">
              <button type="button" onClick={() => open(false)}>
                Done
              </button>
              <button className="primary" disabled={task.pending || !input.trim()}>
                {task.pending ? "Checking…" : "Check in with code"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
