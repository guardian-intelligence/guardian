import { useNavigate } from "@tanstack/react-router";
import { useState, useRef } from "react";
import { ambiguousSave, api, saveOnce, useTask, RequestError } from "./client";
import { prefix, type EventType } from "./model";
import { ErrorLine } from "./ui";

type Attempt = {
  key: string;
  body?: unknown;
  version?: number | undefined;
};
function lookup(key: string): Attempt | undefined {
  try {
    const value = sessionStorage.getItem(key);
    if (value && /^[0-9a-f-]{36}$/.test(value)) return { key: value };
  } catch {
    // A private browsing context may disable storage.
  }
  return undefined;
}
function remember(slot: string, key?: string) {
  try {
    if (key) sessionStorage.setItem(slot, key);
    else sessionStorage.removeItem(slot);
  } catch {
    // The in-memory attempt is still usable while this page is open.
  }
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    savedInvite?: { id: string; updated: boolean; h24: boolean; comparison?: string };
  }
}
export function useInviteSave(
  id: string | undefined,
  h24: boolean,
  onFailure: (code?: string) => void,
  comparison = "",
) {
  const navigate = useNavigate();
  const slot = "anveio.calendar.save." + (id ?? "new");
  const [recovery, saveAttempt] = useState(() => lookup(slot));
  const [result, setResult] = useState<string>();
  const task = useTask();
  const prior = useRef<{ signature: string; key: string } | null>(null);
  function clear() {
    remember(slot);
    saveAttempt(undefined);
    task.setError("");
  }
  function send(attempt: Attempt) {
    void task.run(async () => {
      const { key, body, version } = attempt;
      remember(slot, key);
      let saved: string;
      try {
        const row =
          body !== undefined
            ? await saveOnce<EventType>(id ? `invites/${id}` : "invites", {
                key,
                owner: true,
                method: id ? "PATCH" : "POST",
                version,
                body,
              })
            : await api<EventType>("invites/recovery", { key, owner: true });
        clear();
        // Only the matching status route reads the saved invitation. A
        // navigation failure cannot turn a committed save into a retry.
        saved = row.id;
        setResult(saved);
      } catch (err) {
        const uncertain =
          ambiguousSave(err) &&
          !(err instanceof RequestError && err.code === "calendar_unavailable");
        if (uncertain || body === undefined) {
          saveAttempt(attempt);
          if (uncertain)
            throw new Error("We couldn’t verify the save. Check your connection and try again.");
        } else {
          clear();
          onFailure(err instanceof RequestError ? err.code : undefined);
        }
        throw err;
      }
      try {
        await navigate({
          to: "/calendar/$",
          params: { _splat: "invitation/" + saved },
          replace: true,
          state: { savedInvite: { id: saved, h24, updated: !!id, comparison } },
        });
      } catch {
        location.replace(prefix + "/invitation/" + saved);
      }
    });
  }
  return {
    ...task,
    result,
    save: (body: unknown, version?: number) => {
      const signature = JSON.stringify([version, body]);
      if (prior.current?.signature !== signature)
        prior.current = { signature, key: crypto.randomUUID() };
      send({ key: prior.current.key, body, version });
    },
    recover: recovery && (
      <section className="av-result av-surface">
        <h1>Check your last save</h1>
        <p>
          {recovery.body
            ? "The connection dropped while saving. Retry with the same request to avoid creating another link."
            : "This tab closed before the save was confirmed. Check for the saved invitation without creating a new link."}
        </p>
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions">
          <a className="av-btn" href={prefix + "/links"}>
            View links
          </a>
          <button type="button" disabled={task.pending} onClick={clear}>
            {recovery.body ? "Back to draft" : "Dismiss"}
          </button>
          <button
            type="button"
            className="primary"
            disabled={task.pending}
            onClick={() => send(recovery)}
          >
            {task.pending ? "Checking…" : recovery.body ? "Retry save" : "Find saved invitation"}
          </button>
        </div>
      </section>
    ),
  };
}
