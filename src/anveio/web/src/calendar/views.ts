import * as v from "valibot";
import { type CalendarState, idSchema, instant, line } from "./model";
import { invalid, parse, conflict, fail, requireValue } from "./errors";
import { checkVersion, unknown, type Call } from "./request";
import { iso } from "./time";
import { interpret } from "./filterQuery";
import {
  tableSchema,
  personalCriteria,
  viewSchema,
  categories,
  filterSchema,
  type View,
  type ViewFilter,
} from "./viewModel";

export function validateFilters(filters: ViewFilter[]) {
  const seen = new Set<string>();
  for (const f of filters) {
    if (seen.has(f.id)) invalid("Each filter can appear only once.");
    seen.add(f.id);
    if (f.type === "dateRange") {
      const { startDate, endDate } = f.value;
      if (!startDate && !endDate) invalid("Choose a date range.");
      if (startDate && endDate && startDate > endDate)
        invalid("Choose dates in chronological order.");
    }
    if (
      f.type === "multiSelect" &&
      f.id === "status" &&
      f.value.some((s) => !["pending", "cancelled", "accepted", "rejected"].includes(s))
    )
      invalid("Unknown booking status.");
  }
  return filters;
}
function tableDraft({ id: _id, createdAt: _c, updatedAt: _u, version: _v, ...draft }: View) {
  return draft;
}

function present(s: CalendarState, v: View) {
  return {
    ...v,
    teamId: v.teamId ?? null,
    teamName: s.teams.find((x) => x.id === v.teamId)?.name ?? null,
    hiddenFilterCount: 0,
  };
}
function restrict(s: CalendarState, view: v.InferOutput<typeof viewSchema>) {
  const team = s.teams.find((t) => t.id === view.teamId);
  if (view.scope === "USER") {
    if (view.teamId) invalid("A personal view cannot have a team.");
    return;
  }
  if (!team) invalid("Choose an existing team for this view.");
  const group = view.filters.find((f) => f.id === "teamId");
  if (
    group &&
    group.type === "multiSelect" &&
    (group.value.length !== 1 || group.value[0] !== team.id)
  )
    invalid("A team view can only include that team.");
  for (const f of view.filters) {
    if (
      f.id === "eventTypeId" &&
      f.value.some((id) => !s.events.some((x) => x.id === id && x.teamId === team.id))
    )
      invalid("Choose only links belonging to this team.");
    if (f.id === "hostIds" && f.value.some((id) => !team.hostIds.includes(id)))
      invalid("Choose only hosts belonging to this team.");
  }
  if (!group) {
    if (view.filters.length >= 50) invalid("Leave room for the team filter.");
    view.filters.push({ id: "teamId", type: "multiSelect", value: [team.id] });
  }
}
export function viewRoutes(s: CalendarState, req: Call) {
  const { parts, body, method, now, q } = req;
  const [, id, op, extra] = parts;
  if (extra) return unknown();
  const get = method === "GET",
    post = method === "POST";
  if (id === "teams" && !op && get) {
    parse(tableSchema, q.get("tableIdentifier"));
    return s.teams.map((team) => ({ teamId: team.id, canCreateTeamView: true }));
  }
  if (id === "ai-filters") {
    if (op === "availability" && get) return { available: false, localRules: true };
    if (!op && post) {
      const { query } = parse(
        v.strictObject({ query: line(500), tableIdentifier: tableSchema }),
        body,
      );
      return {
        engine: "local-rules",
        filters: validateFilters(parse(v.array(filterSchema), interpret(query, now, s.profile))),
      };
    }
    return unknown();
  }
  if (id === "share-links" && post) {
    if (op === "resolve") {
      const { tableIdentifier, shareLink } = parse(
        v.strictObject({ tableIdentifier: tableSchema, shareLink: idSchema }),
        body,
      );
      const saved = requireValue(
        s.viewShares.find(
          (item) =>
            item.id === shareLink &&
            item.tableIdentifier === tableIdentifier &&
            item.expiresAt > iso(now),
        ),
        "This filter link is missing or has expired.",
      );
      return {
        filters: saved.filters,
        searchTerm: saved.searchTerm,
        personalFiltersUnavailable: false,
      };
    }
    if (op) return unknown();
    const values = parse(
      v.strictObject({ tableIdentifier: tableSchema, ...personalCriteria }),
      body,
    );
    if (!values.filters.length && !values.searchTerm)
      invalid("Choose a filter or enter search text first.");
    validateFilters(values.filters);
    const shareLink = crypto.randomUUID(),
      expiresAt = iso(now + 7 * 86400000);
    s.viewShares.push({ ...values, id: shareLink, expiresAt });
    return { status: "created", shareLink, expiresAt };
  }
  if (op) return unknown();
  if ((!id || id === "default") && get) {
    const table = parse(tableSchema, q.get("tableIdentifier"));
    if (id) return s.viewDefaults.find((x) => x.id === table)?.view ?? null;
    return s.savedViews
      .filter((x) => x.tableIdentifier === table)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 500)
      .map((x) => present(s, x));
  }
  if (id === "default" && method === "PUT") {
    const { tableIdentifier: table, view } = parse(
      v.strictObject({
        tableIdentifier: tableSchema,
        view: v.nullable(
          v.variant("type", [
            v.strictObject({ type: v.literal("user"), id: idSchema }),
            v.strictObject({ type: v.literal("system"), id: v.picklist(categories) }),
          ]),
        ),
      }),
      body,
    );
    if (view?.type === "user")
      requireValue(s.savedViews.find((x) => x.id === view.id && x.tableIdentifier === table));
    s.viewDefaults = s.viewDefaults.filter((d) => d.id !== table);
    if (view) s.viewDefaults.push({ id: table, view });
    return view;
  }
  if ((!id && post) || (id && method === "PATCH")) {
    const old = id ? requireValue(s.savedViews.find((x) => x.id === id)) : undefined;
    const { updatedAt, ...patch } = body;
    if (old) {
      checkVersion(req, old.version);
      if (updatedAt !== undefined && parse(instant, updatedAt) !== old.updatedAt)
        fail(412, "outdated", "This view has changed. Refresh and try again.");
      if ("tableIdentifier" in patch && patch.tableIdentifier !== old.tableIdentifier)
        invalid("You cannot move a view to another table.");
    } else if (updatedAt !== undefined) invalid("Leave out updatedAt for a new view.");
    const data = parse(viewSchema, { ...(old ? tableDraft(old) : {}), ...patch });
    if (old && (data.scope !== old.scope || data.teamId !== (old.teamId ?? null)))
      invalid("A saved view cannot change owners.");
    validateFilters(data.filters);
    restrict(s, data);
    if (new Set(data.sorting.map((x) => x.id)).size !== data.sorting.length)
      invalid("Use each sort column once.");
    const table = s.savedViews.filter((x) => x.tableIdentifier === data.tableIdentifier);
    if (!old && table.length >= 500) conflict("This table already has 500 views.");
    if (
      table.some(
        (x) =>
          x !== old &&
          (x.teamId ?? null) === data.teamId &&
          x.name.toLowerCase() === data.name.toLowerCase(),
      )
    )
      conflict("Give the view a different name.");
    const saved = {
      ...data,
      id: old?.id ?? crypto.randomUUID(),
      version: (old?.version ?? 0) + 1,
      createdAt: old?.createdAt ?? iso(now),
      updatedAt: iso(old ? Math.max(now, Date.parse(old.updatedAt) + 1) : now),
    };
    if (old) Object.assign(old, saved);
    else s.savedViews.push(saved);
    return present(s, saved);
  }
  if (id && method === "DELETE") {
    const row = requireValue(s.savedViews.find((x) => x.id === id));
    checkVersion(req, row.version);
    s.savedViews = s.savedViews.filter((x) => x !== row);
    s.viewDefaults = s.viewDefaults.filter((x) => x.view.id !== id);
    return { id };
  }
  return unknown();
}
