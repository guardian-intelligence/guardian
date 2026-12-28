import * as v from "valibot";
import { line } from "./model";
import { invalid } from "./errors";

export const comparisons = {
  equal: "is",
  not_equal: "is not",
  like: "contains",
  not_like: "does not contain",
  starts_with: "starts with",
  is_empty: "is empty",
  is_not_empty: "is not empty",
  greater: "is greater than",
  greater_or_equal: "is at least",
  less: "is less than",
  less_or_equal: "is at most",
  between: "is between",
  not_between: "is outside",
  select_equals: "matches",
  select_not_equals: "does not match",
  select_any_in: "is one of",
  select_not_any_in: "is none of",
} as const;
export const comparisonSchema = v.strictObject({
  field: line(100),
  operator: v.picklist(Object.keys(comparisons) as (keyof typeof comparisons)[]),
  values: v.optional(v.pipe(v.array(line(250)), v.maxLength(40)), []),
});
export const conditionGroup = {
  matches: v.optional(v.picklist(["all", "any", "none", "not_all"]), "all"),
  conditions: v.pipe(v.array(comparisonSchema), v.minLength(1), v.maxLength(16)),
};
export type Condition = v.InferOutput<typeof comparisonSchema>;
export type ConditionGroup = v.InferOutput<ReturnType<typeof createGroup>>;
function createGroup() {
  return v.strictObject(conditionGroup);
}
export type Answers = Record<string, string | number | boolean | string[]>;
export const noValue = (op: Condition["operator"]) => op === "is_empty" || op === "is_not_empty";
export function validateGroup(g: ConditionGroup, fields: Set<string>) {
  for (const { field, operator: op, values } of g.conditions) {
    if (!fields.has(field)) invalid("Choose a question or booking field on this link.");
    if (noValue(op)) continue;
    const range = op === "between" || op === "not_between";
    if (range ? values.length !== 2 : op.endsWith("_in") ? !values.length : values.length !== 1)
      invalid("Check the number of comparison values.");
    if (
      (range || op.startsWith("greater") || op.startsWith("less")) &&
      values.some((v) => !Number.isFinite(Number(v)))
    )
      invalid("Enter numbers for this comparison.");
    if (range && Number(values[0]) > Number(values[1])) invalid("Enter the lower bound first.");
  }
}
export function matches(g: ConditionGroup, answers: Answers) {
  const results = g.conditions.map(({ field, operator, values }) => {
    const raw = Object.hasOwn(answers, field) ? answers[field] : undefined;
    const value = String(raw ?? "")
      .trim()
      .toLowerCase();
    if (operator === "is_empty") return !value;
    if (operator === "is_not_empty") return !!value;
    if (!value) return false;
    const all = values.map((v) => v.trim().toLowerCase());
    const first = all[0] ?? "";
    if (Array.isArray(raw)) {
      const items = raw.map((s) => s.trim().toLowerCase());
      if (operator === "select_any_in") return items.some((s) => all.includes(s));
      if (operator === "select_not_any_in") return items.every((s) => !all.includes(s));
      if (operator === "select_equals" || operator === "equal") return items.includes(first);
      if (operator === "select_not_equals" || operator === "not_equal")
        return !items.includes(first);
      if (!["like", "not_like", "starts_with"].includes(operator)) return false;
    }
    switch (operator) {
      case "equal":
      case "select_equals":
        return value === first;
      case "not_equal":
      case "select_not_equals":
        return value !== first;
      case "like":
        return value.includes(first);
      case "not_like":
        return !value.includes(first);
      case "starts_with":
        return value.startsWith(first);
      case "select_any_in":
        return all.includes(value);
      case "select_not_any_in":
        return !all.includes(value);
      case "greater":
        return +value > +first;
      case "greater_or_equal":
        return +value >= +first;
      case "less":
        return +value < +first;
      case "less_or_equal":
        return +value <= +first;
      case "between":
        return +value >= +first && +value <= Number(all[1]);
      case "not_between":
        return +value < +first || +value > Number(all[1]);
    }
  });
  switch (g.matches) {
    case "all":
      return results.every(Boolean);
    case "none":
      return !results.some(Boolean);
    case "any":
      return results.some(Boolean);
    case "not_all":
      return !results.every(Boolean);
  }
}
