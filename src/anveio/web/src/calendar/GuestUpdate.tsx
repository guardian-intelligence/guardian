import { useState } from "react";
import { Download } from "lucide-react";
import { useData, useLiveChecks } from "./client";
import type { Booking } from "./model";
import { bookingUpdate, updateFields } from "./bookingUpdate";
import { downloadUpdate } from "./emailDraft";
import { CopyButton, ErrorLine, Loading, Modal, Toggle } from "./ui";

export function GuestUpdate({
  original,
  current,
  close,
  refresh,
}: {
  original: Booking;
  current: Booking;
  close: () => void;
  refresh: () => void;
}) {
  const [place, showPlace] = useState(false);
  const [receipt, showReceipt] = useState(false);
  const [attachment, attach] = useState(false);
  const [note, setNote] = useState("");
  const check = useData<Booking>("bookings/" + original.uid, true);
  useLiveChecks(true, check.refresh, 15000);
  const stale =
    original.version !== current.version ||
    (!!check.data && check.data.version !== original.version);
  const fields = updateFields(original);
  const preview = bookingUpdate(original, { place, receipt, attachment, note }, location.origin);
  return (
    <Modal title="Guest update" close={close}>
      {stale ? (
        <div className="av-stack">
          <ErrorLine>This booking changed. Review it before preparing an update.</ErrorLine>
          <button
            onClick={() => {
              refresh();
              close();
            }}
          >
            Review latest booking
          </button>
        </div>
      ) : check.error ? (
        <div className="av-stack">
          <ErrorLine>{check.error}</ErrorLine>
          <button onClick={check.refresh}>Check again</button>
        </div>
      ) : !check.data ? (
        <Loading />
      ) : (
        <div className="av-stack av-update">
          <p>
            Review the message for {original.attendee.name}. The draft has no recipient. Nothing
            will be sent.
          </p>
          <section className="av-subgroup av-stack" aria-label="Message preview">
            <strong>{preview.subject}</strong>
            <div className="av-description">{preview.text}</div>
            {preview.attachment && <small>Attached · anveio.ics</small>}
          </section>
          <label>
            Personal message <small>Optional</small>
            <textarea
              aria-label="Personal message"
              maxLength={500}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {fields.place && (
            <Toggle label="Include confirmed location" checked={place} onChange={showPlace} />
          )}
          {fields.receipt && (
            <Toggle
              label="Include private booking link"
              hint="Anyone with this link can see the booking. Share only with this guest."
              checked={receipt}
              onChange={showReceipt}
            />
          )}
          {fields.attachment && (
            <Toggle
              label="Attach calendar file to draft"
              hint="An importable copy. Calendar apps may handle changes differently."
              checked={attachment}
              onChange={attach}
            />
          )}
          <div className="av-actions end">
            <button type="button" onClick={close}>
              Back
            </button>
            <CopyButton
              key={[place, receipt, note].join("-")}
              label="Copy message"
              text={preview.text}
              html={preview.html}
            />
            <button className="primary" type="button" onClick={() => downloadUpdate(preview)}>
              <Download />
              Download draft (.eml)
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
