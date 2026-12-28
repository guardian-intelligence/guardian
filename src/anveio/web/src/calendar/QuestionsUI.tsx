import { type Question, type BookInput, visibleField } from "./model";
export { Fields } from "./QuestionEditor";
type Answers = BookInput["bookingFieldsResponses"];
type Answer = Answers[string];
export function QuestionInputs({
  fields,
  answers,
  setAnswers,
  locked,
}: {
  fields: Question[];
  answers: Answers;
  setAnswers: (a: Answers) => void;
  locked?: Set<string>;
}) {
  function setAnswer(key: string, value: Answer) {
    const updated = { ...answers, [key]: value };
    for (const f of fields) if (!visibleField(f, updated)) delete updated[f.slug];
    setAnswers(updated);
  }
  return fields
    .filter((f) => visibleField(f, answers))
    .map((f) => {
      const value = answers[f.slug] ?? "";
      const change = (v: Answer) => setAnswer(f.slug, v);
      const disabled = !!locked?.has(f.slug) && Object.hasOwn(answers, f.slug);
      const values = Array.isArray(value) ? value : [];
      const attrs = {
        required: f.required,
        disabled,
        value: String(value),
        placeholder: f.placeholder,
      };
      const caption = (
        <>
          {f.label}
          {f.required && <span className="required"> *</span>}
        </>
      );
      if (f.type === "radio" || f.type === "checkboxGroup")
        return (
          <fieldset key={f.slug} className="av-stack av-answers" disabled={disabled}>
            <legend>{caption}</legend>
            {f.options.map((o, i) => (
              <label key={o} className="av-check">
                {f.type === "radio" ? (
                  <input
                    name={"choice-" + f.slug}
                    type="radio"
                    required={f.required}
                    checked={value === o}
                    onChange={() => change(o)}
                  />
                ) : (
                  <input
                    type="checkbox"
                    required={f.required && !values.length && i === 0}
                    checked={values.includes(o)}
                    onChange={(e) =>
                      change(e.target.checked ? [...values, o] : values.filter((x) => x !== o))
                    }
                  />
                )}
                {o}
              </label>
            ))}
          </fieldset>
        );
      return (
        <label key={f.slug} className={f.type === "checkbox" ? "av-check" : ""}>
          {caption}
          {f.type === "select" ? (
            <select {...attrs} onChange={(e) => change(e.target.value)}>
              <option value="">{f.placeholder || "Select an option"}</option>
              {f.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          ) : f.type === "multiSelect" ? (
            <select
              multiple
              size={Math.max(2, Math.min(f.options.length, 6))}
              {...attrs}
              value={values}
              onChange={(e) => change(Array.from(e.target.selectedOptions, (x) => x.value))}
            >
              {f.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          ) : f.type === "multiEmail" ? (
            <EmailList values={values} field={f} disabled={disabled} change={change} />
          ) : f.type === "textarea" ? (
            <textarea
              {...attrs}
              minLength={f.minLength}
              maxLength={f.maxLength ?? 2000}
              onChange={(e) => change(e.target.value)}
            />
          ) : f.type === "checkbox" ? (
            <input
              type="checkbox"
              disabled={disabled}
              checked={!!value}
              required={f.required}
              onChange={(e) => change(e.target.checked)}
            />
          ) : (
            <input
              {...attrs}
              type={f.type === "phone" ? "tel" : f.type === "address" ? "text" : f.type}
              autoComplete={f.type === "address" ? "street-address" : undefined}
              step={f.type === "number" ? "any" : undefined}
              maxLength={2000}
              onChange={(e) =>
                change(
                  f.type === "number" && e.target.value !== ""
                    ? Number(e.target.value)
                    : e.target.value,
                )
              }
            />
          )}
        </label>
      );
    });
}

function EmailList({
  values,
  field,
  disabled,
  change,
}: {
  values: string[];
  field: Question;
  disabled: boolean;
  change: (v: Answer) => void;
}) {
  return (
    <input
      type="email"
      multiple
      required={field.required}
      disabled={disabled}
      defaultValue={values.join(", ")}
      placeholder={field.placeholder || "Emails separated by commas"}
      onChange={(e) =>
        change(
          e.target.value
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean),
        )
      }
    />
  );
}
