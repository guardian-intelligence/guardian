import * as v from "valibot";
import { type CalendarState, answersSchema, int } from "./model";
import { matches, validateGroup, type Answers } from "./conditions";
import {
  formSchema,
  type FormInput,
  type FormPublic,
  type FormResult,
  type MatchStep,
  type RoutingEntry,
  type RoutingForm,
} from "./routingModel";
import { conflict, fail, invalid, parse, requireValue } from "./errors";
import { checkVersion, unknown, paginate, type Call } from "./request";
import { checkAnswers, validateQuestions, publicQuestions } from "./questions";
import { iso, MINUTE } from "./time";
import { eventBy, listing } from "./events";
import { signal } from "./lifecycle";
import { eligibleForRoute } from "./routedHost";
import { slotsFor, overrideQuery } from "./slotQuery";
import { responseRows } from "./routingReports";

function draft({ id: _id, version: _v, createdAt: _c, updatedAt: _u, ...data }: RoutingForm) {
  return data;
}

function validate(s: CalendarState, raw: unknown): FormInput {
  const form = parse(formSchema, raw);
  validateQuestions(form.fields);
  if (!form.fields.some((f) => !f.hidden)) invalid("Show at least one routing question.");
  const fields = new Set(form.fields.map((f) => f.slug));
  const names = new Set<string>();
  for (const rule of form.routes) {
    validateGroup(rule, fields);
    const key = rule.name.toLowerCase();
    if (names.has(key)) invalid("Give each route a different name.");
    names.add(key);
  }
  for (const a of [...form.routes.map((r) => r.action), form.fallback]) {
    if (a.type !== "eventTypeRedirectUrl") continue;
    const event = s.events.find((e) => e.id === a.eventTypeId && !e.options);
    if (!event) invalid("Choose an existing reusable link.");
    if (new Set(a.hostIds).size !== a.hostIds.length) invalid("Choose each host only once.");
    eligibleForRoute(event, a);
  }
  return form;
}

function decide(form: FormInput, raw: unknown) {
  const answers = parse(answersSchema, raw);
  if (!Object.keys(answers).length) invalid("Provide at least one answer.");
  for (const q of form.fields) {
    const x = answers[q.slug];
    if (q.type === "number" && typeof x === "string" && x.trim() && Number.isFinite(+x))
      answers[q.slug] = +x;
  }
  checkAnswers(form.fields, answers);
  const checks: MatchStep[] = [];
  for (const route of form.routes) {
    const matched = matches(route, answers);
    checks.push({ name: route.name, matched });
    if (matched)
      return { answers, checks, action: route.action, matched: route.name, fallback: false };
  }
  return { answers, checks, action: form.fallback, matched: "Fallback", fallback: true };
}

function calculate(
  s: CalendarState,
  form: FormInput,
  raw: unknown,
  req: Call,
  hostId?: string,
  preview = false,
) {
  const { action, matched, checks, fallback } = decide(form, raw);
  const test = preview ? { matched, checks, fallback } : {};
  if (action.type === "customPageMessage") return { ...test, routingCustomMessage: action.value };
  if (action.type === "externalRedirectUrl")
    return { ...test, routingExternalRedirectUrl: action.value };
  const { e } = eventBy(s, { eventTypeId: action.eventTypeId }, req.now);
  const event = eligibleForRoute(e, action, hostId);
  return {
    ...test,
    eventTypeId: e.id,
    ...(preview ? { eventTitle: e.title } : {}),
    slots: slotsFor(
      s,
      event,
      req,
      undefined,
      req.parts[2] === "calculate-host-override-slots" && hostId
        ? overrideQuery(hostId, req.q)
        : undefined,
    ),
  };
}

export function publicRouting(s: CalendarState, req: Call): FormPublic | FormResult {
  const {
    method,
    parts: [, slug, extra],
    now,
    body,
  } = req;
  if (!slug || extra) return unknown();
  const form = requireValue(
    s.routingForms.find((x) => x.slug === slug && x.enabled),
    "This form is unavailable.",
  );
  if (method === "GET") {
    const { name, description, fields, version } = form;
    const responseId = req.headers.get("x-anveio-routing");
    const entry = responseId
      ? s.routingEntries.find(
          (r) =>
            r.id === responseId &&
            r.formId === form.id &&
            r.version === version &&
            r.expiresAt > iso(now) &&
            !r.bookingUids.length,
        )
      : undefined;
    const previous = entry?.eventTypeId
      ? s.events.find(
          (e) =>
            e.id === entry.eventTypeId && e.enabled && (!e.expiresAt || e.expiresAt > iso(now)),
        )
      : undefined;
    return {
      name,
      description,
      fields: publicQuestions(fields),
      version,
      organizerName: s.profile.name,
      ...(previous ? { previous: listing(s, previous, now) } : {}),
      theme: s.profile.theme,
    };
  }
  if (method !== "POST") return unknown();
  const input = parse(
    v.strictObject({ version: int(1, Number.MAX_SAFE_INTEGER), answers: answersSchema }),
    body,
  );
  if (form.version !== input.version)
    fail(412, "outdated", "This form has changed. Reload it to continue.");
  const { answers, action, matched, fallback, checks } = decide(form, input.answers);
  const event =
    action.type === "eventTypeRedirectUrl"
      ? eventBy(s, { eventTypeId: action.eventTypeId }, now).e
      : null;
  const entry: RoutingEntry = {
    id: crypto.randomUUID(),
    formId: form.id,
    formName: form.name,
    version: form.version,
    createdAt: iso(now),
    expiresAt: iso(now + 24 * 60 * MINUTE),
    checks,
    answers,
    matched,
    fallback,
    labels: Object.fromEntries(form.fields.map((f) => [f.slug, f.label])),
    eventTypeId: event?.id ?? null,
    eventTitle: event?.title ?? null,
    hostIds: action.type === "eventTypeRedirectUrl" ? action.hostIds : [],
    action: action.type,
    bookingUids: [],
  };
  s.routingEntries.push(entry);
  const fields: Answers = {
    ...answers,
    formId: form.id,
    formName: form.name,
    route: matched,
    eventTypeId: event?.id ?? "",
  };
  signal(s, "FORM_SUBMITTED", fields, now);
  if (fallback) signal(s, "ROUTING_FORM_FALLBACK_HIT", fields, now);
  if (!event) signal(s, "FORM_SUBMITTED_NO_EVENT", fields, now);
  if (action.type === "customPageMessage") return { routingCustomMessage: action.value };
  if (action.type === "externalRedirectUrl") return { routingExternalRedirectUrl: action.value };
  return {
    eventTypeId: event!.id,
    info: listing(s, event!, now),
    routing: { responseId: entry.id },
  };
}

export function routingAdmin(s: CalendarState, req: Call) {
  const { parts, body, method, now, q } = req;
  const [, id, op, sub, host] = parts;
  const get = method === "GET",
    post = method === "POST";
  if (parts.length > 5) return unknown();
  if (!id && get)
    return s.routingForms.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (id === "preview" && post && !op)
    return calculate(s, validate(s, body.form), body.answers, req, undefined, true);
  const old = id ? requireValue(s.routingForms.find((f) => f.id === id)) : undefined;
  if (old) checkVersion(req, old.version);
  if (old && op === "calculate-slots" && post && (!sub || (sub === "with-host" && host))) {
    return calculate(s, old, body, req, host);
  }
  if (old && op === "calculate-host-override-slots" && post && sub && !host)
    return calculate(s, old, body, req, sub);
  if (sub) return unknown();
  if (old && get) {
    if (!op) return old;
    if (op === "responses") return paginate(responseRows(s, old.id), q, (r) => r.id);
    if (op === "history")
      return paginate(
        s.routingHistory.filter((h) => h.formId === id).sort((a, b) => b.version - a.version),
        q,
        (h) => h.id,
      );
  }
  if (op) return unknown();
  if (old && method === "DELETE") {
    if (s.routingEntries.some((r) => r.formId === old.id))
      conflict("This form has responses. Pause it to keep the history.");
    s.routingForms = s.routingForms.filter((f) => f !== old);
    s.routingHistory = s.routingHistory.filter((h) => h.formId !== old.id);
    return { id };
  }
  if ((!old && post) || (old && method === "PATCH")) {
    const before = old ? draft(old) : undefined;
    const input = validate(s, { ...before, ...body });
    if (s.routingForms.some((f) => f.slug === input.slug && f !== old))
      conflict("That routing URL is already in use.");
    const changed = (Object.keys(input) as (keyof FormInput)[]).filter(
      (k) => JSON.stringify(input[k]) !== JSON.stringify(before?.[k]),
    );
    if (old && !changed.length) return old;
    const row = {
      ...input,
      id: old?.id ?? crypto.randomUUID(),
      createdAt: old?.createdAt ?? iso(now),
      updatedAt: iso(now),
      version: (old?.version ?? 0) + 1,
    };
    if (old) Object.assign(old, row);
    else s.routingForms.push(row);
    s.routingHistory.push({
      id: crypto.randomUUID(),
      formId: row.id,
      changed,
      version: row.version,
      at: iso(now),
    });
    return row;
  }
  return unknown();
}
