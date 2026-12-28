import { useEffect, useState } from "react";
import { Check, Search } from "lucide-react";
import type { BookingIndex } from "./bookingViews";
import type { LinksView } from "./model";
import { useData } from "./client";
import { dateIn, dayLabel } from "./time";
import { ErrorLine, Loading, Modal } from "./ui";

type Selection = {
  data: Pick<BookingIndex, "profile" | "events" | "linkCount">;
  selected: string[];
  change: (ids: string[]) => void;
};
export function BookingLinkFilter({
  data,
  selected,
  change,
  label,
}: Selection & { label: string }) {
  const [open, show] = useState(false);
  const [recent, remember] = useState<{ id: string; title: string }>();
  const id = selected.length === 1 ? selected[0] : "";
  return (
    <>
      <select
        className="av-auto"
        aria-label={label}
        value={id}
        onChange={(e) => {
          const value = e.target.value;
          if (value === "find") show(true);
          else change(value ? [value] : []);
        }}
      >
        <option value="">{selected.length > 1 ? selected.length + " links" : "All links"}</option>
        {data.linkCount > 50 && <option value="find">Search all links…</option>}
        {data.events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.title}
          </option>
        ))}
        {id && !data.events.some((e) => e.id === id) && (
          <option value={id}>{recent?.id === id ? recent.title : "Selected link"}</option>
        )}
      </select>
      {open && (
        <Modal title="Filter by link" close={() => show(false)}>
          <LinkResults
            data={data}
            selected={selected}
            onSelect={remember}
            change={(ids) => {
              show(false);
              change(ids);
            }}
          />
        </Modal>
      )}
    </>
  );
}
export function MultipleLinks(props: Selection) {
  const [open, show] = useState(false);
  return (
    <details onToggle={(e) => show(e.currentTarget.open)}>
      <summary>Links · {props.selected.length || "All"}</summary>
      {open && <LinkResults {...props} multiple />}
    </details>
  );
}
function LinkResults({
  data,
  selected,
  change,
  multiple,
  onSelect,
}: Selection & { multiple?: boolean; onSelect?: (event: { id: string; title: string }) => void }) {
  const [search, type] = useState("");
  const [page, move] = useState(1);
  const [term, apply] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => apply(search), 150);
    return () => clearTimeout(timer);
  }, [search]);
  const result = useData<LinksView>(
    search === term ? { path: "workspace/links", body: { search, page } } : "",
    true,
  );
  const current = result.data;
  const pages = current ? Math.ceil(current.total / current.pageSize) : 0;
  return (
    <div className="av-stack av-link-results">
      <div className="av-search">
        <Search />
        <input
          type="search"
          aria-label="Search all links"
          maxLength={200}
          placeholder="Title, address or tag"
          value={search}
          onChange={(e) => {
            type(e.target.value);
            move(1);
          }}
        />
      </div>
      {multiple && selected.length > 0 && (
        <div className="av-actions">
          <span>{selected.length} selected</span>
          <button type="button" onClick={() => change([])}>
            Clear selection
          </button>
        </div>
      )}
      {result.error ? (
        <div className="av-actions">
          <ErrorLine>{result.error}</ErrorLine>
          <button type="button" onClick={result.refresh}>
            Retry
          </button>
        </div>
      ) : !current ? (
        <Loading />
      ) : (
        <>
          {current.events.length === 0 ? (
            <p>No matching links.</p>
          ) : (
            <div className="av-rows">
              {current.events.map((e) => {
                const on = selected.includes(e.id);
                return (
                  <button
                    type="button"
                    key={e.id}
                    aria-pressed={on}
                    className="av-item"
                    disabled={multiple && !on && selected.length >= 100}
                    onClick={() => {
                      onSelect?.({ id: e.id, title: e.title });
                      change(
                        !multiple
                          ? [e.id]
                          : on
                            ? selected.filter((id) => id !== e.id)
                            : [...selected, e.id],
                      );
                    }}
                  >
                    <div className="av-item-body">
                      <strong>{e.title}</strong>
                      <small>
                        {e.options
                          ? "One-off · " +
                            dayLabel(dateIn(e.options[0]!, data.profile.timeZone), "full")
                          : "/" + e.slug}{" "}
                        · {e.lengthInMinutes} min
                      </small>
                    </div>
                    {on && <Check />}
                  </button>
                );
              })}
            </div>
          )}
          {pages > 1 && (
            <div className="av-actions end">
              <button
                type="button"
                disabled={current.page <= 1}
                onClick={() => move(current.page - 1)}
              >
                Previous
              </button>
              <span>
                Page {current.page} of {pages}
              </span>
              <button
                type="button"
                disabled={current.page >= pages}
                onClick={() => move(current.page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
