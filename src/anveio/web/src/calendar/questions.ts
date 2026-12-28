import * as v from "valibot";
import { type Question, type BookInput, visibleField, email } from "./model";
import { invalid, parse } from "./errors";
type Rules = Pick<Question, "requireEmails" | "excludeEmails">;
export const choiceTypes = new Set(["select", "radio", "checkboxGroup", "multiSelect"]);
export const conditionalTypes = new Set([...choiceTypes, "checkbox"]);
export const multiple = new Set(["checkboxGroup", "multiSelect", "multiEmail"]);
export const systemSlugs = new Set([
  "name",
  "email",
  "phone",
  "attendeePhoneNumber",
  "title",
  "location",
  "notes",
  "guests",
  "rescheduleReason",
  "smsReminderNumber",
  "aiAgentCallPhoneNumber",
]);
export const formSlug = (label: string) =>
  label
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

export function validateEmailRules(field: Rules) {
  for (const item of [...(field.requireEmails ?? []), ...(field.excludeEmails ?? [])]) {
    const suffix = item.replace(/^@/, "");
    if (!v.is(email, suffix.includes("@") ? item : "test@" + suffix))
      invalid("Use an email address or a domain such as example.com.");
  }
}
export function checkEmailRules(field: Rules, address: string) {
  const value = address.toLowerCase();
  const domain = value.split("@")[1];
  const matches = (x: string) => x === value || x === domain || x === "@" + domain;
  if (
    field.excludeEmails?.some(matches) ||
    (field.requireEmails?.length && !field.requireEmails.some(matches))
  )
    invalid("This address can't be used for this booking. Try another email address.");
}
export function publicQuestions(fields: Question[]) {
  return fields
    .filter((f) => !f.hidden)
    .map(({ excludeEmails: _ex, requireEmails: _in, ...rest }) => rest);
}
export function validateQuestions(items: Question[], hasDefaults = false) {
  const fields = new Map<string, Question>();
  for (const q of items) {
    if (fields.has(q.slug) || Object.hasOwn(Object.prototype, q.slug) || q.slug === "prototype")
      invalid("Give each question a unique identifier.");
    if (hasDefaults && systemSlugs.has(q.slug))
      invalid("That identifier belongs to a default question.");
    const key = q.showWhen?.fieldSlug ?? q.when?.field;
    if (key) {
      const source = fields.get(key);
      if (!source || source.hidden) invalid("Questions can only depend on earlier visible fields.");
      if (q.showWhen) {
        if (q.when || !conditionalTypes.has(source.type))
          invalid("Choose one earlier choice question.");
        const allowed = source.type === "checkbox" ? ["true", "false"] : source.options;
        if (q.showWhen.anyOf.some((a) => !allowed.includes(a)))
          invalid("Choose a listed conditional answer.");
      }
    }
    if (
      choiceTypes.has(q.type) &&
      (!q.options.length || new Set(q.options).size !== q.options.length)
    )
      invalid("Enter distinct answer options.");
    if (
      (q.minLength != null || q.maxLength != null) &&
      (q.type !== "textarea" || (q.minLength ?? 0) > (q.maxLength ?? 2000))
    )
      invalid("Check the long text length limits.");
    if (q.requireEmails?.length || q.excludeEmails?.length) {
      if (q.type !== "email") invalid("Only email questions can restrict domains.");
      validateEmailRules(q);
    }
    fields.set(q.slug, q);
  }
}

export const validPhone = (value: string) =>
  /^[+()\d. -]{5,40}$/.test(value) && /\d{5,}/.test(value.replace(/\D/g, ""));

export function checkAnswer(
  field: Question,
  val: BookInput["bookingFieldsResponses"][string] | undefined,
) {
  const { type, required, label, options } = field;
  const malformed = () => invalid("Check the answer to “" + label + "”.");
  if (
    val === undefined ||
    val === "" ||
    val === false ||
    (Array.isArray(val) && val.length === 0)
  ) {
    if (required) invalid("Answer the question “" + label + "”.");
    if ((val === false && type !== "checkbox") || (Array.isArray(val) && !multiple.has(type)))
      malformed();
    return;
  }
  if (multiple.has(type)) {
    if (!Array.isArray(val)) return malformed();
    const entries = type === "multiEmail" ? val.map((address) => parse(email, address)) : val;
    if (new Set(entries).size !== entries.length) invalid("Enter each answer only once.");
    if (type !== "multiEmail" && entries.some((x) => !options.includes(x)))
      invalid("Choose listed answers.");
    return;
  }
  if (type === "checkbox") {
    if (typeof val !== "boolean") malformed();
    return;
  }
  if (type === "number") {
    if (!Number.isFinite(val)) malformed();
    return;
  }
  if (typeof val !== "string") return malformed();
  if ((type === "select" || type === "radio") && !options.includes(val))
    invalid("Choose a listed answer.");
  if (
    type === "textarea" &&
    (val.length < (field.minLength ?? 0) || val.length > (field.maxLength ?? 2000))
  )
    invalid("Check the length of “" + label + "”.");
  if (type === "email") checkEmailRules(field, parse(email, val));
  if (type === "url" && (!/^https?:\/\/[^\s]+$/i.test(val) || !URL.canParse(val)))
    invalid("Enter a web address.");
  if (type === "phone" && !validPhone(val)) invalid("Enter a phone number.");
}
export function checkAnswers(fields: Question[], answers: BookInput["bookingFieldsResponses"]) {
  const allowed = new Set<string>();
  for (const field of fields) {
    if (!visibleField(field, answers)) continue;
    allowed.add(field.slug);
    checkAnswer(field, Object.hasOwn(answers, field.slug) ? answers[field.slug] : undefined);
  }
  if (Object.keys(answers).some((k) => !allowed.has(k))) invalid("Unknown booking field.");
}
