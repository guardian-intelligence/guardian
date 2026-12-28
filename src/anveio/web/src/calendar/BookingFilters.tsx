import { allTags } from "./OrganizerTags";
import { useState } from "react";
import { ArrowRight, CalendarDays, ListFilter, Search, X } from "lucide-react";
import { manage, useTask } from "./client";
import { BookingLinkFilter, MultipleLinks } from "./BookingLinkFilter";
import type { BookingIndex } from "./bookingViews";
import {
  categories,
  currentTable,
  presets,
  type ViewOptions,
  type ViewFilter,
  type Category,
} from "./viewModel";
import { ErrorLine, Modal, Segments, Toggle } from "./ui";

type Props = { data: BookingIndex; options: ViewOptions; update: (v: ViewOptions) => void };
const columns = [
  "attendeeEmail",
  "location",
  "hosts",
  "lengthInMinutes",
  "uid",
  "createdAt",
  "updatedAt",
] as const;
const titles = {
  attendeeEmail: "Guest email",
  uid: "Booking UID",
  createdAt: "Created at",
  updatedAt: "Updated at",
  attendee: "Attendee name",
  title: "Title",
  location: "Location",
  hosts: "Hosts",
  lengthInMinutes: "Duration",
};
const operators = {
  contains: "contains",
  notContains: "doesn’t contain",
  equals: "is",
  startsWith: "starts with",
  endsWith: "ends with",
};
const categoryLabel = (s: string) =>
  s === "Pending" ? "Unconfirmed" : s === "Cancelled" ? "Canceled" : s;
const identify = (f: ViewFilter, data: BookingIndex) => {
  if (f.id === "tags") return "Tags · " + f.value.join(", ");
  if (f.type === "multiSelect")
    return f.value
      .map(
        (x) =>
          data.events.find((e) => e.id === x)?.title ??
          data.teams.find((team) => team.id === x)?.name ??
          data.hosts.find((h) => h.id === x)?.name ??
          (x === "owner" ? data.profile.name : x),
      )
      .join(", ");
  if (f.type === "dateRange")
    return (
      (f.id === "createdAt" ? "Created " : f.id === "updatedAt" ? "Updated " : "") +
      (f.value.startDate ?? "Any date") +
      (f.value.endDate === f.value.startDate ? "" : " – " + (f.value.endDate ?? "any date"))
    );
  if (f.type === "text")
    return titles[f.id] + " " + operators[f.value.operator] + " " + f.value.operand;
  if (f.type === "number")
    return (
      { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=" }[f.value.operator] +
      " " +
      f.value.operand +
      " min"
    );
  return f.id === "absent"
    ? f.value === "yes"
      ? "No-show"
      : "Not marked absent"
    : categoryLabel(f.value);
};
function replace(filters: ViewFilter[], id: ViewFilter["id"], item?: ViewFilter) {
  const rest = filters.filter((f) => f.id !== id);
  return item ? [...rest, item] : rest;
}
function Advanced({ data, options, update, close }: Props & { close: () => void }) {
  const [draft, set] = useState(options);
  const selectedLinks = draft.filters.find((f) => f.id === "eventTypeId");
  const selectedTags = draft.filters.find((f) => f.id === "tags");
  const tags = allTags([
    { tags: data.tags },
    { tags: selectedTags?.type === "multiSelect" ? selectedTags.value : [] },
  ]);
  const [query, ask] = useState("");
  const task = useTask();
  const sort = draft.sorting[0] ?? { id: "startTime", direction: "asc" };
  function patch(changes: Partial<ViewOptions>) {
    set({ ...draft, ...changes });
  }
  function put(id: ViewFilter["id"], value?: ViewFilter) {
    patch({ filters: replace(draft.filters, id, value) });
  }
  const range = draft.filters.find((f) => f.id === "startTime");
  const start = range?.type === "dateRange" ? (range.value.startDate ?? "") : "";
  const end = range?.type === "dateRange" ? (range.value.endDate ?? "") : "";
  function dates(from: string, to: string) {
    put(
      "startTime",
      from || to
        ? {
            id: "startTime",
            type: "dateRange",
            value: { ...(from ? { startDate: from } : {}), ...(to ? { endDate: to } : {}) },
          }
        : undefined,
    );
  }
  function datesFor(id: "updatedAt" | "createdAt") {
    const f = draft.filters.find((x) => x.id === id);
    const from = f?.type === "dateRange" ? (f.value.startDate ?? "") : "";
    const to = f?.type === "dateRange" ? (f.value.endDate ?? "") : "";
    const change = (startDate: string, endDate: string) =>
      put(
        id,
        startDate || endDate
          ? {
              type: "dateRange",
              id,
              value: { ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}) },
            }
          : undefined,
      );
    const name = id === "createdAt" ? "Created" : "Updated";
    return (
      <div className="av-row">
        <label>
          {name} from
          <input type="date" value={from} onChange={(e) => change(e.target.value, to)} />
        </label>
        <label>
          {name} through
          <input type="date" value={to} onChange={(e) => change(from, e.target.value)} />
        </label>
      </div>
    );
  }
  const [comparisons, setComparisons] = useState<Record<string, keyof typeof operators>>({});
  function textField(id: "attendee" | "attendeeEmail" | "uid" | "title" | "location") {
    const f = draft.filters.find((x) => x.id === id);
    const op =
      f?.type === "text"
        ? f.value.operator
        : (comparisons[id] ?? (id === "uid" ? "equals" : "contains"));
    const value = f?.type === "text" ? f.value.operand : "";
    const change = (operator: keyof typeof operators, operand: string) =>
      put(id, operand ? { type: "text", id, value: { operator, operand } } : undefined);
    const name = id === "attendeeEmail" ? "Attendee email" : titles[id];
    return (
      <div key={id} className="av-stack av-filter-field">
        <span>{name}</span>
        <div className="av-row">
          <select
            aria-label={name + " comparison"}
            value={op}
            onChange={(e) => {
              const next = e.target.value as keyof typeof operators;
              setComparisons({ ...comparisons, [id]: next });
              change(next, value);
            }}
          >
            {Object.entries(operators).map(([key, title]) => (
              <option value={key} key={key}>
                {title}
              </option>
            ))}
          </select>
          <input
            aria-label={name}
            placeholder={name}
            value={value}
            maxLength={255}
            onChange={(e) => change(op, e.target.value)}
          />
        </div>
      </div>
    );
  }
  const invalidDates = draft.filters.some(
    (f) =>
      f.type === "dateRange" &&
      f.value.startDate &&
      f.value.endDate &&
      f.value.startDate > f.value.endDate,
  );
  function multiple(
    id: "hostIds" | "status" | "eventTypeId" | "teamId" | "tags",
    label: string,
    choices: [string, string][],
  ) {
    const f = draft.filters.find((x) => x.id === id);
    const current = f?.type === "multiSelect" ? f.value : [];
    return (
      <details>
        <summary>
          {label} · {current.length || "All"}
        </summary>
        <div className="av-trigger-grid">
          {choices.map(([key, name]) => (
            <label key={key} className="av-check">
              <input
                type="checkbox"
                checked={current.includes(key)}
                onChange={(e) => {
                  const value = e.target.checked
                    ? [...current, key]
                    : current.filter((x) => x !== key);
                  put(id, value.length ? { id, type: "multiSelect", value } : undefined);
                }}
              />
              {name}
            </label>
          ))}
        </div>
      </details>
    );
  }
  return (
    <Modal title="Filter and sort" close={close}>
      <div className="av-fields">
        <form
          className="av-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim())
              void task.run(async () => {
                const parsed = await manage<{ filters: ViewFilter[] }>("saved-views/ai-filters", {
                  tableIdentifier: currentTable,
                  query,
                });
                patch({ filters: parsed.filters, searchTerm: "" });
              });
          }}
        >
          <label>
            Quick filter
            <div className="av-row">
              <input
                value={query}
                maxLength={500}
                placeholder="Pending bookings this week"
                onChange={(e) => ask(e.target.value)}
              />
              <button
                className="av-icon"
                aria-label="Interpret filter"
                disabled={!query.trim() || task.pending}
              >
                <ArrowRight />
              </button>
            </div>
          </label>
          <small>
            Local rules recognize a status, date, guest or duration. Try “confirmed calls over 20
            minutes”.
          </small>
          <ErrorLine>{task.error}</ErrorLine>
        </form>
        <div className="av-actions">
          {draft.filters.map((f) => (
            <button key={f.id} className="av-chip" onClick={() => put(f.id)}>
              {identify(f, data)}
              <X />
            </button>
          ))}
        </div>
        <div className="av-row">
          <label>
            From
            <input type="date" value={start} onChange={(e) => dates(e.target.value, end)} />
          </label>
          <label>
            Through
            <input type="date" value={end} onChange={(e) => dates(start, e.target.value)} />
          </label>
        </div>
        <details>
          <summary>Created and updated dates</summary>
          <div className="av-stack">
            {datesFor("createdAt")}
            {datesFor("updatedAt")}
          </div>
        </details>
        <details>
          <summary>Attendee and booking details</summary>
          <div className="av-stack">
            {(["attendee", "attendeeEmail", "uid", "title", "location"] as const).map(textField)}
          </div>
        </details>
        {multiple(
          "status",
          "Status",
          ["accepted", "pending", "cancelled", "rejected"].map((k) => [k, k]),
        )}
        {data.linkCount > 50 ? (
          <MultipleLinks
            data={data}
            selected={selectedLinks?.type === "multiSelect" ? selectedLinks.value : []}
            change={(value) =>
              put(
                "eventTypeId",
                value.length ? { id: "eventTypeId", type: "multiSelect", value } : undefined,
              )
            }
          />
        ) : (
          multiple(
            "eventTypeId",
            "Links",
            data.events.map((e) => [e.id, e.title]),
          )
        )}
        {!!tags.length &&
          multiple(
            "tags",
            "Tags",
            tags.map((t) => [t, t]),
          )}
        {!!data.teams.length &&
          multiple(
            "teamId",
            "Teams",
            data.teams.map((t) => [t.id, t.name]),
          )}
        {!!data.hosts.length &&
          multiple("hostIds", "Hosts", [
            ["owner", data.profile.name],
            ...data.hosts.map((h): [string, string] => [h.id, h.name]),
          ])}
        <hr />
        <div className="av-row">
          <label>
            Sort by
            <select
              value={sort.id}
              onChange={(e) =>
                patch({ sorting: [{ ...sort, id: e.target.value as typeof sort.id }] })
              }
            >
              <option value="startTime">Meeting time</option>
              <option value="createdAt">Created</option>
              <option value="updatedAt">Last updated</option>
              <option value="attendeeEmail">Guest email</option>
              <option value="location">Location</option>
              <option value="uid">Booking UID</option>
              <option value="title">Title</option>
              <option value="attendee">Guest</option>
              {!!data.hosts.length && <option value="hosts">Host</option>}
              <option value="lengthInMinutes">Duration</option>
              <option value="status">Status</option>
            </select>
          </label>
          <label>
            Order
            <select
              value={sort.direction}
              onChange={(e) =>
                patch({ sorting: [{ ...sort, direction: e.target.value as "asc" | "desc" }] })
              }
            >
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
        </div>
        <label>
          Rows per page
          <select
            value={draft.pageSize}
            onChange={(e) => patch({ pageSize: Number(e.target.value) })}
          >
            {[...new Set([10, 25, 50, 100, draft.pageSize])].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <details>
          <summary>Show additional details</summary>
          <div className="av-stack">
            {columns.map((id) => (
              <Toggle
                key={id}
                label={titles[id]}
                checked={!!draft.columnVisibility[id]}
                onChange={(visible) =>
                  patch({ columnVisibility: { ...draft.columnVisibility, [id]: visible } })
                }
              />
            ))}
          </div>
        </details>
        <div className="av-actions end">
          <button
            onClick={() => {
              setComparisons({});
              set(presets("Upcoming"));
              ask("");
            }}
          >
            Reset
          </button>
          <button
            className="primary"
            disabled={
              invalidDates ||
              task.pending ||
              draft.filters.some((f) => f.type === "text" && !f.value.operand.trim())
            }
            onClick={() => {
              update(draft);
              close();
            }}
          >
            Apply filters
          </button>
        </div>
      </div>
    </Modal>
  );
}
export function BookingFilters(props: Props) {
  const { data, options, update } = props;
  const [open, show] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const group = options.filters.find((f) => f.id === "category")?.value ?? "All";
  const links = options.filters.find((f) => f.id === "eventTypeId");
  const times = options.filters.find((f) => f.type === "dateRange" && f.id === "startTime");
  const checked = links?.type === "multiSelect" ? links.value : [];
  const date =
    times?.type === "dateRange" && times.value.startDate === times.value.endDate
      ? times.value.startDate
      : "";
  const chips = options.filters.filter(
    (f) =>
      f.id !== "category" &&
      !(f.id === "eventTypeId" && checked.length === 1) &&
      !(f.id === "startTime" && date),
  );
  function put(id: ViewFilter["id"], filter?: ViewFilter) {
    update({ ...options, filters: replace(options.filters, id, filter) });
  }
  return (
    <>
      <div className="av-actions">
        <Segments<Category>
          label="Booking status"
          value={group as Category}
          choose={(key) =>
            update({
              ...options,
              filters: replace(options.filters, "category", {
                id: "category",
                type: "singleSelect",
                value: key,
              }),
              sorting: presets(key).sorting,
            })
          }
          values={categories.map((k) => [k, categoryLabel(k)])}
        />
        <div className="av-search">
          <Search />
          <input
            type="search"
            aria-label="Search bookings"
            maxLength={255}
            placeholder="Name or email"
            value={options.searchTerm ?? ""}
            onChange={(e) => update({ ...options, searchTerm: e.target.value })}
          />
        </div>
        <BookingLinkFilter
          label="Filter by link"
          data={data}
          selected={checked}
          change={(value) =>
            put(
              "eventTypeId",
              value.length ? { id: "eventTypeId", type: "multiSelect", value } : undefined,
            )
          }
        />
        {editingDate || date ? (
          <input
            autoFocus={editingDate}
            onBlur={() => setEditingDate(false)}
            className="av-auto"
            type="date"
            aria-label="Filter by date"
            value={date ?? ""}
            onChange={(e) =>
              put(
                "startTime",
                e.target.value
                  ? {
                      id: "startTime",
                      type: "dateRange",
                      value: { startDate: e.target.value, endDate: e.target.value },
                    }
                  : undefined,
              )
            }
          />
        ) : (
          <button onClick={() => setEditingDate(true)}>
            <CalendarDays />
            Date
          </button>
        )}
        <button onClick={() => show(true)}>
          <ListFilter />
          Filters
        </button>
      </div>
      {!!chips.length && (
        <div className="av-actions">
          {chips.map((f) => (
            <button key={f.id} className="av-chip" onClick={() => put(f.id)}>
              {identify(f, data)}
              <X />
            </button>
          ))}
        </div>
      )}
      {open && <Advanced {...props} close={() => show(false)} />}
    </>
  );
}
