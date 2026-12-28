import { useState } from "react";
import { type AlternativeTimes, type EventType } from "./model";
import { endOf, rangeLabel } from "./time";
import { explanation, useInvitePreview, type Spacing } from "./InvitePreview";
import { ErrorLine, Modal } from "./ui";

export default function ReviewAlternatives({
  groups,
  existing,
  duration,
  spacing,
  zone,
  h24,
  chosen,
  apply,
  close,
}: {
  groups: AlternativeTimes[];
  existing: EventType;
  duration: number;
  spacing: Spacing;
  zone: string;
  h24: boolean;
  chosen: string[];
  apply: (starts: string[]) => void;
  close: () => void;
}) {
  const [selected, pick] = useState<string[]>([]);
  const [keep, retain] = useState(false);
  const candidates = [...new Set(groups.flatMap((group) => group.starts))].sort();
  const review = useInvitePreview({
    enabled: true,
    grid: [],
    chosen: candidates,
    extra: [],
    existing,
    duration,
    spacing,
    zone,
  });
  const next = [...new Set(keep ? [...chosen, ...selected] : selected)].sort();
  const unavailable = selected.some((t) => !review.index.get(t)?.available);
  const full = next.length > 3;
  const current = next.length === chosen.length && next.every((t) => chosen.includes(t));
  const format = (t: string, z: string) => rangeLabel(t, endOf(t, duration), z, h24, "compact");
  return (
    <Modal title="Guest suggestions" close={close}>
      <div className="av-stack av-alt-review">
        <p>
          Choose up to three times to offer on this link. Check the changes in your draft before
          saving. No meeting is booked.
        </p>
        <strong>
          Your time · {zone.replaceAll("_", " ")} · {duration} min
        </strong>
        {duration !== existing.lengthInMinutes && (
          <small>
            The guest saw {existing.lengthInMinutes} minutes when suggesting these times.
          </small>
        )}
        <div className="av-stack av-alt-list">
          {candidates.map((t) => {
            const checked = selected.includes(t);
            const status = review.index.get(t);
            const other = [
              ...new Set(groups.filter((row) => row.starts.includes(t)).map((row) => row.timeZone)),
            ].filter((z) => z !== zone);
            return (
              <label key={t} className="av-alt-option">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && (!status?.available || selected.length >= 3)}
                  onChange={(e) =>
                    pick(
                      e.target.checked ? [...selected, t] : selected.filter((value) => value !== t),
                    )
                  }
                />
                <span>
                  <strong>{format(t, zone)}</strong>
                  {other.map((z) => (
                    <small key={z}>Guest · {format(t, z)}</small>
                  ))}
                  {chosen.includes(t) && <small>Already in this draft</small>}
                  <small>
                    {status
                      ? explanation(status) || "Available"
                      : review.error
                        ? "Couldn’t check this time"
                        : "Checking…"}
                  </small>
                </span>
              </label>
            );
          })}
        </div>
        {review.error && <ErrorLine>{review.error}</ErrorLine>}
        {!!chosen.length && (
          <label className="av-alt-option">
            <input type="checkbox" checked={keep} onChange={(e) => retain(e.target.checked)} />
            Keep my current choices too
          </label>
        )}
        <small role="status">
          {unavailable
            ? "A selected time is unavailable. Uncheck it to continue."
            : full
              ? "Keep three or fewer times."
              : current
                ? "These times are already in the draft."
                : !selected.length
                  ? "Choose a suggested time to continue."
                  : keep
                    ? "Your draft will have " + next.length + " choices."
                    : "This selection will replace your draft’s current times."}
        </small>
        <div className="av-actions av-wrap end">
          <button className="quiet" type="button" onClick={review.refresh}>
            Check again
          </button>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={!selected.length || current || unavailable || full || !!review.error}
            onClick={() => apply(next)}
          >
            Use selected times
          </button>
        </div>
      </div>
    </Modal>
  );
}
