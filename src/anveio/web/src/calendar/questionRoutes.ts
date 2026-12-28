import * as v from "valibot";
import { invalid, parse, requireValue } from "./errors";
import { unknown, type Call } from "./request";
import { bookerLayoutsSchema, type EventType, type Question, systemNames } from "./model";
import { visibleLayouts } from "./appearance";
import { defaultMap } from "./defaultQuestions";

const workflow = (field: unknown) =>
  field === "smsReminderNumber" || field === "aiAgentCallPhoneNumber";
const isDefault = (id: unknown) => systemNames.some((k) => k === id);
const customType = (type: Question["type"]) =>
  type === "text"
    ? "shortText"
    : type === "textarea"
      ? "longText"
      : type === "radio"
        ? "radioGroup"
        : type;
export const currentFields = (req: Call) => req.headers.get("cal-api-version") === "2026-06-12";

export function fieldOutput(e: EventType, req: Call) {
  if (!currentFields(req)) return e.bookingFields;
  return [
    ...Object.values(defaultMap(e)),
    ...e.bookingFields.map(({ when, ...row }) => ({
      ...row,
      field: "custom",
      type: customType(row.type),
      showWhen: row.showWhen ?? (when ? { fieldSlug: when.field, anyOf: [when.equals] } : null),
    })),
  ];
}
export function eventOutput(e: EventType, req: Call, profile?: import("./model").Profile) {
  if (profile && e.inheritLayouts) e = { ...e, layouts: visibleLayouts(e, profile) };
  if (!currentFields(req)) return e;
  const { systemFields: _defaults, ...rest } = e;
  return {
    ...rest,
    bookingFields: fieldOutput(e, req),
    bookerLayouts: { defaultLayout: e.layouts[0], enabledLayouts: e.layouts },
  };
}
type Node = Record<string, unknown>;
const array = v.pipe(v.array(v.looseObject({})), v.maxLength(36));
function separate(entries: Node[]) {
  const systemFields = entries.filter((item) => isDefault(item.field));
  const bookingFields = entries.filter((item) => !isDefault(item.field) && !workflow(item.field));
  return { systemFields, bookingFields };
}
export function normalizeFieldInput(raw: Node, req: Call) {
  let input = raw;
  if (Object.hasOwn(raw, "bookerLayouts")) {
    const { bookerLayouts, ...rest } = raw;
    const { defaultLayout, enabledLayouts } = parse(bookerLayoutsSchema, bookerLayouts);
    if (
      !enabledLayouts.includes(defaultLayout) ||
      new Set(enabledLayouts).size !== enabledLayouts.length
    )
      invalid("Choose different layouts and enable the default layout.");
    const layouts = [defaultLayout, ...enabledLayouts.filter((l) => l !== defaultLayout)];
    if (rest.layouts !== undefined && JSON.stringify(rest.layouts) !== JSON.stringify(layouts))
      invalid("Use one layout preference.");
    input = { ...rest, layouts };
  }
  if (!Object.hasOwn(input, "bookingFields")) return input;
  const rows = parse(array, input.bookingFields);
  if (currentFields(req) && !rows.length) invalid("Include at least one booking field.");
  if (currentFields(req) || rows.some((c) => isDefault(c.field) || workflow(c.field))) {
    const separated = separate(rows);
    const guests = separated.systemFields.find((q) => q.field === "guests");
    return {
      ...input,
      ...separated,
      ...(guests && typeof guests.hidden === "boolean" ? { allowGuests: !guests.hidden } : {}),
    };
  }
  return input;
}

export function modifyFields(e: EventType, req: Call, save: (patch: Node) => EventType) {
  const { method, parts, body } = req;
  const sub = parts[3];
  if (method === "GET" && !sub) return fieldOutput(e, req);
  const done = (patch: Node) => fieldOutput(save(patch), req);
  if (method === "DELETE" && sub) {
    if (isDefault(sub) || workflow(sub)) invalid("Default questions can't be removed.");
    requireValue(e.bookingFields.find((q) => q.slug === sub));
    return done({ bookingFields: e.bookingFields.filter((q) => q.slug !== sub) });
  }
  if (sub || !["PUT", "POST", "PATCH"].includes(method)) return unknown();
  const rows = parse(array, body.bookingFields);
  if (!rows.length && (method !== "PUT" || currentFields(req)))
    invalid("Include at least one question.");
  if (method === "PUT") {
    const parts = separate(rows);
    const guests = parts.systemFields.find((f) => f.field === "guests");
    return done({ ...parts, allowGuests: !e.seats && guests?.hidden !== true });
  }
  if (method === "POST") {
    if (rows.some((row) => row.field !== undefined && row.field !== "custom"))
      invalid("Only custom questions can be added.");
    return done({ bookingFields: [...e.bookingFields, ...rows] });
  }
  const defaults: Node[] = (e.systemFields ?? []).map((f) => ({ ...f }));
  const custom: Node[] = e.bookingFields.map((q) => ({ ...q }));
  const seen = new Set<string>();
  let allowGuests = e.allowGuests;
  for (const row of rows) {
    const { slug, ...changes } = row;
    if (
      typeof slug !== "string" ||
      seen.has(slug) ||
      !Object.keys(changes).length ||
      workflow(slug)
    )
      invalid("Update each existing field only once by identifier.");
    seen.add(slug);
    if (
      Object.entries(changes).some(
        ([k, v]) => k === "field" || k === "type" || (v === null && k !== "showWhen"),
      )
    )
      invalid("Field types are fixed. Only showWhen can be null.");
    if (isDefault(slug)) {
      const i = defaults.findIndex((f) => f.field === slug);
      defaults[i < 0 ? defaults.length : i] = {
        ...(i < 0 ? { field: slug } : defaults[i]),
        ...changes,
      };
      if (slug === "guests" && typeof changes.hidden === "boolean")
        allowGuests = !changes.hidden && !e.seats;
    } else {
      const i = custom.findIndex((f) => f.slug === slug);
      if (i < 0) invalid("Select an existing question.");
      custom[i] = { ...custom[i], ...changes, ...("showWhen" in changes ? { when: null } : {}) };
    }
  }
  return done({ bookingFields: custom, systemFields: defaults, allowGuests });
}
