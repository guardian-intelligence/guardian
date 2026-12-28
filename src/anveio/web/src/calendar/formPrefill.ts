import { clipText } from "./clipText";
import * as v from "valibot";
import { answerSchema, visibleField, type Question, type BookInput } from "./model";
import { checkAnswer, multiple } from "./questions";

export function prefillQuestions(fields: Question[], q: URLSearchParams) {
  const answers: BookInput["bookingFieldsResponses"] = {};
  const locked = new Set<string>();
  for (const field of fields) {
    const k = field.slug;
    if (!q.has(k) || !visibleField(field, answers)) continue;
    const value = q.get(k)?.trim();
    if (!value) continue;
    const result = v.safeParse(
      answerSchema,
      multiple.has(field.type)
        ? q.getAll(k)
        : field.type === "number"
          ? Number(value)
          : field.type === "checkbox"
            ? value === "true"
              ? true
              : value === "false"
                ? false
                : null
            : value,
    );
    if (!result.success) continue;
    try {
      checkAnswer(field, result.output);
    } catch {
      continue;
    }
    answers[k] = result.output;
    if (field.disableOnPrefill) locked.add(k);
  }
  return { answers, locked };
}

export function getPrefills(fields: Question[], q: URLSearchParams) {
  return {
    ...prefillQuestions(fields, q),
    name: clipText(
      (q.get("name") ?? [q.get("firstName"), q.get("lastName")].filter(Boolean).join(" ")).trim(),
      120,
    ),
    title: clipText(q.get("title")?.trim() ?? "", 240),
    phone: clipText((q.get("attendeePhoneNumber") ?? q.get("phone") ?? "").trim(), 32),
    reason: clipText(q.get("rescheduleReason") ?? "", 2000),
    email: clipText(q.get("email")?.trim() ?? "", 254),
    notes: clipText(q.get("notes") ?? "", 2000),
    guests: q
      .getAll("guests")
      .flatMap((v) => v.split(/[,;\s]+/))
      .filter(Boolean)
      .slice(0, 20),
  };
}
