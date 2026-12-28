import { useState } from "react";
import { Check, FileClock, FilePenLine, Trash2 } from "lucide-react";
import { ambiguousSave, api, RequestError, useTask } from "./client";
import type { DraftContents, DraftRecord } from "./inviteDraft.server";
import type { ComposerSummary } from "./model";
import { rangeLabel, endOf } from "./time";
import { deadlineLabel } from "./deadline";
import { ErrorLine, Modal } from "./ui";

const path = "me/invite-draft";
type Resume = (saved: DraftRecord) => void;
type Options = {
  summary: ComposerSummary["savedDraft"];
  initial: DraftRecord | undefined;
  contents: DraftContents;
  restore: Resume;
  publishing: boolean;
  incomplete: boolean;
  clearEditorError: () => void;
  now: number;
};
export function useSavedInvite({
  summary,
  initial,
  contents,
  restore,
  publishing,
  incomplete,
  clearEditorError,
  now,
}: Options) {
  // Nothing is saved on a timer, navigation or blur. Only an explicit save
  // writes the organizer's draft, and only an explicit resume reads it.
  const [version, revision] = useState(initial?.version ?? summary?.version ?? 0);
  const [available, showSaved] = useState(initial ? !!initial.draft : !!summary?.available);
  const signature = JSON.stringify(contents);
  const [saved, mark] = useState(initial?.draft ? signature : "");
  const [record, show] = useState<DraftRecord>();
  const [deleting, ask] = useState(false);
  const [changed, check] = useState(false);
  const [deadline, expires] = useState(initial?.draft?.deleteAfter);
  const reviewNeeded = changed || !!(deadline && Date.parse(deadline) <= now);
  const task = useTask();
  const active = !!saved;
  const dirty = active && saved !== signature;
  const locked = task.pending || publishing;
  const review = available || reviewNeeded;
  function close() {
    if (task.pending) return;
    show(undefined);
    ask(false);
    task.setError("");
  }
  function read() {
    void task.run(async () => {
      const current = await api<DraftRecord>(path, { owner: true });
      if (current.version !== version) check(true);
      show(current);
    });
  }
  function save() {
    void task.run(async () => {
      try {
        const next = await api<DraftRecord>(path, {
          owner: true,
          method: "PUT",
          version,
          body: contents,
        });
        revision(next.version);
        mark(signature);
        expires(next.draft?.deleteAfter);
        showSaved(true);
        check(false);
      } catch (e) {
        if (ambiguousSave(e) || (e instanceof RequestError && e.status === 412)) {
          check(true);
          throw new Error("Please review the saved draft. We couldn’t verify this version.");
        }
        throw e;
      }
    });
  }
  function detach(next: DraftRecord) {
    show(undefined);
    ask(false);
    mark("");
    expires(undefined);
    clearEditorError();
    revision(next.version);
    showSaved(false);
    check(false);
    task.setError("");
  }
  function remove(current: DraftRecord) {
    void task.run(async () => {
      try {
        const next = await api<DraftRecord>(path, {
          owner: true,
          method: "DELETE",
          version: current.version,
        });
        // Discarding a different copy must not erase a fresh form.
        if (active) restore(next);
        else detach(next);
      } catch (e) {
        ask(false);
        check(true);
        if (ambiguousSave(e))
          throw new Error("Check the saved draft again. Deletion couldn’t be confirmed.");
        throw e;
      }
    });
  }
  const draft = record?.draft,
    copy = draft?.contents.invitation;
  const action = reviewNeeded
    ? "Review draft"
    : active
      ? "Saved draft"
      : available
        ? "Resume draft"
        : "Save draft";
  const controls = (
    <button
      type="button"
      className="av-draft-trigger quiet"
      onClick={review ? read : save}
      disabled={locked || (!review && incomplete)}
      aria-haspopup={review ? "dialog" : undefined}
      title={
        review
          ? "Review the private draft"
          : "Keep one private draft for up to 30 days without holding times"
      }
    >
      {review ? <FileClock /> : <FilePenLine />}
      {task.pending && !record ? (review ? "Opening…" : "Saving…") : action}
    </button>
  );
  const status = (
    <>
      {active && (
        <div className="av-template-note av-draft-status">
          <span role="status">
            {reviewNeeded ? (
              "Review this draft before creating a link."
            ) : dirty ? (
              "This draft has unsaved changes."
            ) : (
              <>
                <Check /> Draft saved for up to 30 days.
              </>
            )}{" "}
            No times held yet.
          </span>
          {dirty && !reviewNeeded && (
            <button type="button" disabled={locked || incomplete} onClick={save}>
              Update draft
            </button>
          )}
        </div>
      )}
      {!record && <ErrorLine>{task.error}</ErrorLine>}
      {record && (
        <Modal title={deleting ? "Delete this draft?" : "Saved draft"} close={close}>
          <section className="av-stack av-load-draft">
            {copy && draft ? (
              <>
                <div>
                  <h3>{copy.title || "Untitled meeting"}</h3>
                  <p>
                    {copy.lengthInMinutes} min · {copy.timeZone.replaceAll("_", " ")}
                  </p>
                </div>
                {!deleting && (
                  <div className="av-stack">
                    {copy.options.length ? (
                      copy.options.map((start) => (
                        <span key={start}>
                          {rangeLabel(
                            start,
                            endOf(start, copy.lengthInMinutes),
                            copy.timeZone,
                            draft.contents.h24,
                          )}
                        </span>
                      ))
                    ) : (
                      <span>No times selected</span>
                    )}
                    <small>
                      No times are held. Draft expires{" "}
                      {deadlineLabel(draft.deleteAfter, copy.timeZone, draft.contents.h24)}.
                    </small>
                  </div>
                )}
                {deleting ? (
                  <p>
                    {active
                      ? "This removes your private draft and clears the editor."
                      : "This removes your private draft. Your open form will stay here."}{" "}
                    This action can’t be undone.
                  </p>
                ) : (
                  <>
                    {reviewNeeded && (
                      <p>This is the current saved copy. Check its details before continuing.</p>
                    )}
                    {(!active || dirty || reviewNeeded) && (
                      <p>Resuming replaces what’s in your editor. We’ll check the times again.</p>
                    )}
                  </>
                )}
              </>
            ) : (
              <p>
                This draft was already deleted, published or expired. Check your links before
                continuing as a new invite.
              </p>
            )}
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-actions">
              {draft &&
                (deleting ? (
                  <button
                    type="button"
                    className="danger"
                    disabled={locked}
                    onClick={() => remove(record)}
                  >
                    <Trash2 />
                    Confirm deletion
                  </button>
                ) : (
                  <button
                    type="button"
                    className="quiet danger"
                    disabled={locked}
                    onClick={() => ask(true)}
                  >
                    <Trash2 />
                    Delete draft
                  </button>
                ))}
              {deleting ? (
                <button type="button" disabled={locked} onClick={() => ask(false)}>
                  Cancel
                </button>
              ) : draft && (!active || dirty || reviewNeeded) ? (
                <button
                  type="button"
                  className="primary"
                  disabled={locked}
                  onClick={() => restore(record)}
                >
                  Resume
                </button>
              ) : draft ? (
                <button type="button" className="primary" onClick={close}>
                  Continue editing
                </button>
              ) : (
                <button type="button" className="primary" onClick={() => detach(record)}>
                  Continue as new
                </button>
              )}
            </div>
          </section>
        </Modal>
      )}
    </>
  );
  return {
    controls,
    status,
    blocked: task.pending || reviewNeeded,
    requireReview: () => check(true),
    draftVersion: active ? version : undefined,
  };
}
