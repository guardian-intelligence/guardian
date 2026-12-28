import { useEffect, useState } from "react";
import { Bookmark, Link2, Settings2, Star, Trash2 } from "lucide-react";
import { absolute, api, manage, message, useTask } from "./client";
import { prefix } from "./model";
import type { BookingIndex } from "./bookingViews";
import { currentTable, presets, categories, type View, type ViewOptions } from "./viewModel";
import { CopyButton, ErrorLine, Modal, Toggle } from "./ui";

function optionsFor({
  filters,
  sorting,
  columnVisibility,
  columnSizing,
  searchTerm,
  pageSize,
}: ViewOptions) {
  return { filters, sorting, columnVisibility, columnSizing, searchTerm, pageSize };
}
type Props = { data: BookingIndex; refresh: () => void };
type Share = { filters: View["filters"]; searchTerm: string | null };
type Dialog = "save" | "edit" | "share" | "";
export function useViews({ data, refresh }: Props) {
  const views = data.savedViews
    .filter((v) => v.tableIdentifier === currentTable)
    .sort((a, b) => a.name.localeCompare(b.name));
  const preferred = data.viewDefaults.find((v) => v.id === currentTable)?.view;
  const category = new URLSearchParams(location.search).get("category");
  const preset = categories.find((c) => c === category);
  const initial = preset ? undefined : views.find((v) => v.id === preferred?.id);
  const [id, setId] = useState(initial?.id ?? "");
  const saved = views.find((v) => v.id === id);
  const [options, apply] = useState<ViewOptions>(() =>
    initial
      ? optionsFor(initial)
      : presets(preset ?? categories.find((c) => c === preferred?.id) ?? "Upcoming"),
  );
  const [dialog, display] = useState<Dialog>("");
  const [name, rename] = useState("");
  const [teamId, scope] = useState("");
  const [pinned, pin] = useState(false);
  const [removing, remove] = useState(false);
  const [link, share] = useState("");
  const [page, move] = useState(0);
  const task = useTask();
  function update(value: ViewOptions) {
    apply(value);
    move(0);
  }
  function load(v?: View) {
    setId(v?.id ?? "");
    update(v ? optionsFor(v) : presets("Upcoming"));
  }
  function show(d: Dialog) {
    task.setError("");
    remove(false);
    display(d);
    rename(d === "edit" && saved ? saved.name : "");
    scope(d === "edit" && saved ? (saved.teamId ?? "") : "");
    pin(d === "edit" && !!saved && saved.id === preferred?.id);
  }
  useEffect(() => {
    let abort: AbortController | undefined;
    function resolve() {
      abort?.abort();
      const target = new URLSearchParams(location.hash.slice(1)).get("filters");
      if (!target) return;
      const controller = new AbortController();
      abort = controller;
      void api<Share>("saved-views/share-links/resolve", {
        owner: true,
        body: { tableIdentifier: currentTable, shareLink: target },
        signal: controller.signal,
      })
        .then((values) => {
          if (!controller.signal.aborted) {
            setId("");
            update({ ...presets("All"), filters: values.filters, searchTerm: values.searchTerm });
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) task.setError(message(error));
        });
    }
    resolve();
    window.addEventListener("hashchange", resolve);
    return () => {
      abort?.abort();
      window.removeEventListener("hashchange", resolve);
    };
  }, []);
  const buttons = (
    <>
      <select
        className="av-auto"
        aria-label="Saved views"
        value={saved?.id ?? ""}
        onChange={(e) => load(views.find((v) => v.id === e.target.value))}
      >
        <option value="">Saved views</option>
        {views.map((v) => (
          <option key={v.id} value={v.id}>
            {v.id === preferred?.id ? "★ " : ""}
            {v.teamId ? (data.teams.find((t) => t.id === v.teamId)?.name ?? "Team") + " · " : ""}
            {v.name}
          </option>
        ))}
      </select>
      {saved && (
        <button
          className="av-icon"
          aria-label="Edit view"
          title="Edit view"
          onClick={() => show("edit")}
        >
          <Settings2 />
        </button>
      )}
      <button onClick={() => show("save")}>
        <Bookmark />
        Save view
      </button>
    </>
  );
  const bar = (
    <div className="av-row av-wrap">
      <div className="av-actions">
        {saved && preferred?.id === saved.id && (
          <span className="av-badge">
            <Star />
            Default
          </span>
        )}
        <button className="quiet" onClick={() => load()}>
          Reset filters
        </button>
        {!!saved && (
          <button className="quiet" onClick={() => load(saved)}>
            Restore saved filters
          </button>
        )}
      </div>
      <button
        className="quiet"
        disabled={task.pending}
        onClick={() =>
          void task.run(async () => {
            const result = await manage<{ shareLink: string }>("saved-views/share-links", {
              tableIdentifier: currentTable,
              filters: options.filters,
              searchTerm: options.searchTerm,
            });
            share(absolute(prefix + "/bookings#filters=" + result.shareLink));
            show("share");
          })
        }
      >
        <Link2 />
        Filter link
      </button>
      {!dialog && <ErrorLine>{task.error}</ErrorLine>}
    </div>
  );

  const modal =
    dialog === "share" ? (
      <Modal title="Filter link" close={() => show("")}>
        <div className="av-stack">
          <p>
            This link opens your filters and search for organizers who already have access. It
            expires in seven days.
          </p>
          <div className="av-copy">
            <input
              readOnly
              aria-label="Filter link"
              value={link}
              onFocus={(ev) => ev.target.select()}
            />
            <CopyButton text={link} />
          </div>
        </div>
      </Modal>
    ) : dialog ? (
      <Modal title={dialog === "edit" ? "Update view" : "Save view"} close={() => show("")}>
        <form
          className="av-fields"
          onSubmit={(e) => {
            e.preventDefault();
            void task.run(async () => {
              const editing = dialog === "edit" && saved ? saved : undefined;
              const result = await manage<View>(
                editing ? "saved-views/" + editing.id : "saved-views",
                {
                  ...optionsFor(options),
                  name,
                  tableIdentifier: currentTable,
                  scope: teamId ? "TEAM" : "USER",
                  teamId: teamId || null,
                },
                editing ? "PATCH" : "POST",
                editing?.version,
              );
              if (pinned || result.id === preferred?.id)
                await manage(
                  "saved-views/default",
                  {
                    tableIdentifier: currentTable,
                    view: pinned ? { type: "user", id: result.id } : null,
                  },
                  "PUT",
                );
              refresh();
              load(result);
              show("");
            });
          }}
        >
          <label>
            View name
            <input
              autoFocus
              required
              maxLength={120}
              placeholder="Partner reviews"
              value={name}
              onChange={(ev) => rename(ev.target.value)}
            />
          </label>
          {!!data.teams.length && (
            <label>
              Save for
              <select
                disabled={dialog === "edit"}
                value={teamId}
                onChange={(e) => scope(e.target.value)}
              >
                <option value="">Personal</option>
                {data.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {teamId && (
            <small>This view opens filtered to this team. It stays in your local workspace.</small>
          )}
          <Toggle label="Open by default" checked={pinned} onChange={pin} />
          <small>Save your current filters, search, sort order, details and page size.</small>
          <ErrorLine>{task.error}</ErrorLine>
          <div className="av-actions end">
            {dialog === "edit" && saved && (
              <button
                className="danger"
                type="button"
                disabled={task.pending}
                onClick={() =>
                  removing
                    ? void task.run(async () => {
                        await manage("saved-views/" + saved.id, {}, "DELETE", saved.version);
                        refresh();
                        load();
                        show("");
                      })
                    : remove(true)
                }
              >
                <Trash2 />
                {removing ? "Confirm delete" : "Delete"}
              </button>
            )}
            <button type="button" onClick={() => show("")}>
              Cancel
            </button>
            <button
              type="submit"
              className="primary"
              disabled={!name.trim() || task.pending || removing}
            >
              {dialog === "edit" ? "Update" : "Save"}
            </button>
          </div>
        </form>
      </Modal>
    ) : null;
  return { options, update, buttons, bar, modal, page, move };
}
