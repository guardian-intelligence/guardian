import { useState } from "react";
import { ArrowUp, ArrowDown, Pencil, Plus, Trash2 } from "lucide-react";
import { type Question, questionSchema } from "./model";
import { choiceTypes, conditionalTypes, formSlug, validateQuestions } from "./questions";
import { parse } from "./errors";
import { ErrorLine, Modal, Toggle } from "./ui";

const types: Record<Question["type"], string> = {
  email: "Email",
  phone: "Phone",
  address: "Address",
  text: "Short text",
  number: "Number",
  textarea: "Long text",
  select: "Select",
  multiSelect: "Multi-select",
  multiEmail: "Multiple emails",
  checkboxGroup: "Checkbox group",
  radio: "Radio group",
  checkbox: "Checkbox",
  url: "URL",
};
const empty: Question = {
  label: "",
  slug: "",
  type: "text",
  options: [],
  required: false,
  when: null,
};
export function EmailRules({
  q,
  change,
}: {
  q: Pick<Question, "requireEmails" | "excludeEmails">;
  change: (patch: Pick<Question, "requireEmails" | "excludeEmails">) => void;
}) {
  return (
    <details open={!!(q.requireEmails?.length || q.excludeEmails?.length)}>
      <summary>Email restrictions</summary>
      <div className="av-stack">
        <small>One domain or address per line. Exclusions always win.</small>
        <label>
          Allowed domains or addresses
          <textarea
            value={q.requireEmails?.join("\n") ?? ""}
            onChange={(e) => change({ requireEmails: e.target.value.split("\n") })}
            placeholder="example.com"
          />
        </label>
        <label>
          Excluded domains or addresses
          <textarea
            value={q.excludeEmails?.join("\n") ?? ""}
            onChange={(e) => change({ excludeEmails: e.target.value.split("\n") })}
            placeholder="noreply@example.com"
          />
        </label>
      </div>
    </details>
  );
}
export const cleaned = (values?: string[]) => values?.map((v) => v.trim()).filter(Boolean);
export function Fields({
  rows,
  change,
  title = "Booking questions",
  hint = "Name and email are required. Additional notes are optional.",
  defaults = false,
}: {
  title?: string;
  hint?: string;
  rows: Question[];
  change: (q: Question[]) => void;
  defaults?: boolean;
}) {
  const [editing, set] = useState<number>();
  const [q, edit] = useState(empty);
  const [manual, setManual] = useState(false);
  const [error, show] = useState("");
  const patch = (p: Partial<Question>) => edit({ ...q, ...p });
  function open(index: number) {
    edit(rows[index] ?? empty);
    setManual(!!rows[index]);
    set(index);
    show("");
  }
  const close = () => {
    set(undefined);
    show("");
  };
  function apply(next: Question[]) {
    try {
      validateQuestions(next, defaults);
      change(next);
      close();
    } catch (e) {
      show((e as Error).message);
    }
  }
  function save() {
    if (editing === undefined) return;
    try {
      const field = parse(questionSchema, {
        ...q,
        options: cleaned(q.options),
        excludeEmails: cleaned(q.excludeEmails),
        requireEmails: cleaned(q.requireEmails),
      });
      const prev = rows[editing]?.slug;
      const next = rows.map((row) =>
        prev && row.when?.field === prev
          ? { ...row, when: { ...row.when, field: field.slug } }
          : prev && row.showWhen?.fieldSlug === prev
            ? { ...row, showWhen: { ...row.showWhen, fieldSlug: field.slug } }
            : row,
      );
      next[editing] = field;
      apply(next);
    } catch (e) {
      show((e as Error).message);
    }
  }
  function move(from: number, to: number) {
    const next = rows.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    apply(next);
  }
  const parents = rows
    .slice(0, editing)
    .filter((row) => !row.hidden && conditionalTypes.has(row.type));
  const source = parents.find((row) => row.slug === (q.showWhen?.fieldSlug ?? q.when?.field));
  const selected = q.showWhen?.anyOf ?? (q.when ? [q.when.equals] : []);
  return (
    <div className="av-stack">
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
      {!!rows.length && (
        <section className="av-rows av-questions">
          {rows.map((row, i) => (
            <div className="av-item" key={row.slug}>
              <div className="av-item-body">
                <strong>{row.label}</strong>
                <small>
                  {types[row.type]} ·{" "}
                  {row.hidden ? "Hidden" : row.required ? "Required" : "Optional"}
                  {row.showWhen || row.when ? " · Conditional" : ""}
                </small>
              </div>
              <div className="av-actions">
                {rows.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="av-icon quiet"
                      disabled={!i}
                      aria-label={"Move " + row.label + " up"}
                      onClick={() => move(i, i - 1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      type="button"
                      className="av-icon quiet"
                      disabled={i === rows.length - 1}
                      aria-label={"Move " + row.label + " down"}
                      onClick={() => move(i, i + 1)}
                    >
                      <ArrowDown />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="av-icon"
                  aria-label={"Edit " + row.label}
                  onClick={() => open(i)}
                >
                  <Pencil />
                </button>
                <button
                  type="button"
                  className="av-icon quiet danger"
                  aria-label={"Remove " + row.label}
                  onClick={() =>
                    apply(
                      rows
                        .filter((_, j) => i !== j)
                        .map((f) =>
                          f.when?.field === row.slug || f.showWhen?.fieldSlug === row.slug
                            ? { ...f, when: null, showWhen: null }
                            : f,
                        ),
                    )
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {editing === undefined && <ErrorLine>{error}</ErrorLine>}
      <button
        type="button"
        className="start"
        disabled={rows.length >= 24}
        onClick={() => open(rows.length)}
      >
        <Plus />
        Add question
      </button>
      {editing !== undefined && (
        <Modal title={rows[editing] ? "Edit question" : "Add question"} close={close}>
          <div
            className="av-stack"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.target as Element).tagName === "INPUT") {
                e.preventDefault();
                save();
              }
            }}
          >
            <label>
              Answer type
              <select
                value={q.type}
                onChange={(e) =>
                  edit({
                    ...empty,
                    label: q.label,
                    slug: q.slug,
                    type: e.target.value as Question["type"],
                    required: q.required,
                    hidden: q.hidden,
                    showWhen: q.showWhen,
                    when: q.when,
                    disableOnPrefill: q.disableOnPrefill,
                  })
                }
              >
                {Object.entries(types).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Question
              <input
                autoFocus
                value={q.label}
                placeholder="What would you like to discuss?"
                maxLength={200}
                onChange={(e) =>
                  patch({
                    label: e.target.value,
                    ...(manual ? {} : { slug: formSlug(e.target.value) }),
                  })
                }
              />
            </label>
            <label>
              Identifier
              <input
                value={q.slug}
                maxLength={80}
                onChange={(e) => {
                  setManual(!!e.target.value);
                  patch({ slug: e.target.value });
                }}
              />
            </label>
            <small>
              Use this identifier in a link to prefill the answer. Use letters, numbers, hyphens or
              underscores.
            </small>
            <Toggle
              label="Disable input when prefilled"
              checked={!!q.disableOnPrefill}
              onChange={(disableOnPrefill) => patch({ disableOnPrefill })}
            />
            {!["checkbox", "radio", "checkboxGroup"].includes(q.type) && (
              <label>
                Placeholder
                <input
                  value={q.placeholder ?? ""}
                  maxLength={250}
                  onChange={(e) => patch({ placeholder: e.target.value })}
                />
              </label>
            )}
            {choiceTypes.has(q.type) && (
              <label>
                Options, one per line
                <textarea
                  rows={3}
                  value={q.options.join("\n")}
                  onChange={(e) => patch({ options: e.target.value.split("\n") })}
                />
              </label>
            )}
            {q.type === "textarea" && (
              <div className="av-row">
                <label>
                  Minimum characters
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={q.minLength ?? ""}
                    placeholder="0"
                    onChange={(e) =>
                      patch({ minLength: e.target.value ? +e.target.value : undefined })
                    }
                  />
                </label>
                <label>
                  Maximum characters
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={q.maxLength ?? ""}
                    placeholder="2000"
                    onChange={(e) =>
                      patch({ maxLength: e.target.value ? +e.target.value : undefined })
                    }
                  />
                </label>
              </div>
            )}
            {q.type === "email" && <EmailRules q={q} change={patch} />}
            {(parents.length > 0 || q.when) && (
              <>
                <label>
                  Show question
                  <select
                    value={q.showWhen?.fieldSlug ?? q.when?.field ?? ""}
                    onChange={(e) =>
                      patch({
                        when: null,
                        showWhen: e.target.value ? { fieldSlug: e.target.value, anyOf: [] } : null,
                      })
                    }
                  >
                    <option value="">Always</option>
                    {q.when && !source && (
                      <option value={q.when.field}>
                        When {q.when.field} is {q.when.equals}
                      </option>
                    )}
                    {parents.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        When “{p.label}” includes…
                      </option>
                    ))}
                  </select>
                </label>
                {source && (
                  <div className="av-stack">
                    {(source.type === "checkbox" ? ["true", "false"] : source.options).map((a) => (
                      <label className="av-check" key={a}>
                        <input
                          type="checkbox"
                          checked={selected.includes(a)}
                          onChange={(e) =>
                            patch({
                              when: null,
                              showWhen: {
                                fieldSlug: source.slug,
                                anyOf: e.target.checked
                                  ? [...selected, a]
                                  : selected.filter((o) => o !== a),
                              },
                            })
                          }
                        />
                        {a}
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            <Toggle
              label="Required"
              checked={q.required}
              onChange={(required) => patch({ required })}
            />
            <Toggle
              label="Hide on booking page"
              checked={!!q.hidden}
              onChange={(hidden) => patch({ hidden })}
            />
            <ErrorLine>{error}</ErrorLine>
            <div className="av-actions end">
              <button type="button" className="quiet" onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                disabled={!q.label.trim() || !q.slug.trim()}
                className="primary"
                onClick={save}
              >
                Save question
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
