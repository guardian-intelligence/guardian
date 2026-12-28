import { lazy, Suspense, useId, useState } from "react";
import { TextCursorInput } from "lucide-react";
import type { DescriptionDetails, DescriptionBlocks } from "./description";
import { MeetingDescription } from "./MeetingDescription";
import { Modal } from "./ui";

const FormatDialog = lazy(() => import("./FormatDialog"));
export type DescriptionValue = { description: string; descriptionBlocks: DescriptionBlocks | null };
export function DescriptionField({
  value,
  change,
}: {
  value: DescriptionDetails;
  change: (value: DescriptionValue) => void;
}) {
  const [open, show] = useState(false);
  const id = useId();
  const rich = !!value.descriptionBlocks?.length;
  return (
    <div className="av-description-field">
      <div className="av-row">
        {rich ? <span>Description</span> : <label htmlFor={id}>Description</label>}
        <button
          type="button"
          className="quiet"
          aria-label={rich ? "Edit formatted description" : "Format description"}
          aria-haspopup="dialog"
          onClick={() => show(true)}
        >
          <TextCursorInput />
          {rich ? "Edit" : "Format"}
        </button>
      </div>
      {rich ? (
        <div className="av-saved-description">
          <MeetingDescription value={value} preview />
        </div>
      ) : (
        <textarea
          id={id}
          rows={3}
          placeholder="What’s the meeting about?"
          maxLength={2000}
          value={value.description}
          onChange={(e) => change({ description: e.target.value, descriptionBlocks: null })}
        />
      )}
      {open && (
        <Modal title="Format description" close={() => show(false)}>
          <Suspense fallback={<p role="status">Opening editor…</p>}>
            <FormatDialog
              value={value}
              close={() => show(false)}
              save={(next) => {
                change(next);
                show(false);
              }}
            />
          </Suspense>
        </Modal>
      )}
    </div>
  );
}
