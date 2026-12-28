import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { manage, useTask } from "./client";
import { slugify, type Dashboard } from "./model";
import type { FormInput, Outcome, Rule, MatchStep, RoutingForm } from "./routingModel";
import { ConditionEditor } from "./ConditionEditor";
import { Fields, QuestionInputs } from "./QuestionsUI";
import { ErrorLine, Title, Toggle } from "./ui";
import type { Answers } from "./conditions";

const initial: FormInput = {
  name: "",
  slug: "",
  description: "",
  enabled: true,
  fields: [
    { slug: "email", type: "email", label: "Work email", options: [], required: true, when: null },
  ],
  routes: [],
  fallback: { type: "customPageMessage", value: "Thank you. We’ve received your answers." },
};
function linkAction(data: Dashboard): Outcome {
  return {
    type: "eventTypeRedirectUrl",
    eventTypeId: data.events.find((e) => !e.options)?.id ?? "",
    hostIds: [],
  };
}

function Destination({
  data,
  action,
  change,
}: {
  data: Dashboard;
  action: Outcome;
  change: (a: Outcome) => void;
}) {
  const links = data.events.filter((e) => !e.options);
  const selected =
    action.type === "eventTypeRedirectUrl"
      ? links.find((e) => e.id === action.eventTypeId)
      : undefined;
  return (
    <div className="av-stack">
      <label>
        Send to
        <select
          value={action.type}
          onChange={(e) => {
            const type = e.target.value;
            change(
              type === "eventTypeRedirectUrl"
                ? linkAction(data)
                : type === "externalRedirectUrl"
                  ? { type, value: "" }
                  : { type: "customPageMessage", value: "" },
            );
          }}
        >
          <option value="eventTypeRedirectUrl" disabled={!links.length}>
            Booking link
          </option>
          <option value="customPageMessage">Message</option>
          <option value="externalRedirectUrl">External website</option>
        </select>
      </label>
      {action.type === "eventTypeRedirectUrl" ? (
        <>
          <label>
            Booking link
            <select
              value={action.eventTypeId}
              onChange={(e) => change({ ...action, eventTypeId: e.target.value, hostIds: [] })}
            >
              {links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                  {l.enabled ? "" : " (paused)"}
                </option>
              ))}
            </select>
          </label>
          {selected?.mode === "roundRobin" && (
            <fieldset className="av-stack">
              <legend>Eligible hosts</legend>
              <small>Leave everyone unchecked to use the full rotation.</small>
              {data.hosts
                .filter((h) => selected.hostIds.includes(h.id))
                .map((h) => (
                  <label className="av-check" key={h.id}>
                    <input
                      type="checkbox"
                      checked={action.hostIds.includes(h.id)}
                      onChange={(e) =>
                        change({
                          ...action,
                          hostIds: e.target.checked
                            ? [...action.hostIds, h.id]
                            : action.hostIds.filter((id) => id !== h.id),
                        })
                      }
                    />
                    {h.name}
                  </label>
                ))}
            </fieldset>
          )}
        </>
      ) : action.type === "customPageMessage" ? (
        <label>
          Message
          <textarea
            maxLength={2000}
            value={action.value}
            onChange={(e) => change({ ...action, value: e.target.value })}
          />
        </label>
      ) : (
        <label>
          Website
          <input
            type="url"
            placeholder="https://example.com/"
            value={action.value}
            onChange={(e) => change({ ...action, value: e.target.value })}
          />
          <small>Visitors choose whether to open this HTTPS link. Answers stay here.</small>
        </label>
      )}
    </div>
  );
}

type Preview = {
  checks: MatchStep[];
  matched: string;
  eventTitle?: string;
  routingCustomMessage?: string;
  routingExternalRedirectUrl?: string;
  slots?: Record<string, unknown[]>;
};
function Trial({ draft }: { draft: FormInput }) {
  const task = useTask();
  const [answers, setAnswers] = useState<Answers>({});
  const [result, show] = useState<Preview>();
  return (
    <form
      className="av-stack"
      onSubmit={(e) => {
        e.preventDefault();
        void task.run(async () =>
          show(await manage<Preview>("routing-forms/preview", { form: draft, answers })),
        );
      }}
    >
      <h2>Test your routes</h2>
      <p>Try a set of answers without saving a response or making a booking.</p>
      <div className="av-stack av-subgroup">
        <h3>{draft.name}</h3>
        {draft.description && <p>{draft.description}</p>}
        <QuestionInputs
          fields={draft.fields}
          answers={answers}
          setAnswers={(a) => {
            setAnswers(a);
            show(undefined);
          }}
        />
      </div>
      <button disabled={task.pending} className="start">
        Test answers
        <ArrowRight />
      </button>
      <ErrorLine>{task.error}</ErrorLine>
      {result && (
        <div className="av-stack av-subgroup" role="status">
          <h3>{result.matched}</h3>
          {result.checks.map((c) => (
            <div className="av-row" key={c.name}>
              <span>{c.name}</span>
              <small>{c.matched ? "Matched" : "Skipped"}</small>
            </div>
          ))}
          <hr />
          <strong>
            {result.eventTitle ?? result.routingCustomMessage ?? result.routingExternalRedirectUrl}
          </strong>
          {result.slots && (
            <p>{Object.values(result.slots).flat().length} open times for this link</p>
          )}
        </div>
      )}
    </form>
  );
}

type Props = {
  data: Dashboard;
  existing: RoutingForm | undefined;
  close: () => void;
  done: () => void;
};
const tabs = ["Basics", "Questions", "Routes", "Test"] as const;
export function RoutingEditor({ data, existing, close, done }: Props) {
  const [form, set] = useState<FormInput>(() => {
    if (!existing) return initial;
    const { name, description, slug, enabled, fields, routes, fallback } = existing;
    return { name, description, slug, enabled, fields, routes, fallback };
  });
  const [edited, mark] = useState(!!existing);
  const [tab, select] = useState<(typeof tabs)[number]>("Basics");
  const [deleting, remove] = useState(false);
  const task = useTask();
  function update(patch: Partial<FormInput>) {
    set({ ...form, ...patch });
    task.setError("");
  }
  function rule(i: number, patch: Partial<Rule>) {
    update({ routes: form.routes.map((r, index) => (index === i ? { ...r, ...patch } : r)) });
  }
  function move(i: number, to: number) {
    const routes = form.routes.slice();
    const [r] = routes.splice(i, 1);
    routes.splice(to, 0, r!);
    update({ routes });
  }
  const hasLinks = data.events.some((l) => !l.options);
  const next = tabs[tabs.indexOf(tab) + 1];
  const routeName = (a: Outcome) =>
    a.type === "eventTypeRedirectUrl"
      ? (data.events.find((e) => e.id === a.eventTypeId)?.title ?? "Select a link")
      : a.type === "customPageMessage"
        ? "Message"
        : "Website";
  return (
    <>
      <Title
        heading={existing?.name ?? "New routing form"}
        sub="Use answers to decide where visitors go next."
      >
        <button className="quiet" onClick={close}>
          <ArrowLeft />
          Forms
        </button>
        <button
          className="primary"
          disabled={!form.name.trim() || !form.slug || !form.fields.length || task.pending}
          onClick={() =>
            void task.run(async () => {
              await manage(
                existing ? "routing-forms/" + existing.id : "routing-forms",
                form,
                existing ? "PATCH" : "POST",
                existing?.version,
              );
              done();
            })
          }
        >
          <Check />
          {existing ? "Save" : "Create form"}
        </button>
      </Title>
      <ErrorLine>{task.error}</ErrorLine>
      <div className="av-editor">
        <nav className="av-stack" aria-label="Form editor">
          {tabs.map((key) => (
            <div className="av-editor-tab" key={key}>
              <button className="quiet" aria-pressed={key === tab} onClick={() => select(key)}>
                {key}
              </button>
            </div>
          ))}
        </nav>
        <section className="av-surface av-fields">
          {tab === "Basics" && (
            <>
              <h2>Basics</h2>
              <label>
                Form name
                <input
                  value={form.name}
                  maxLength={120}
                  placeholder="Talk to the team"
                  onChange={(e) =>
                    update({
                      name: e.target.value,
                      ...(!edited ? { slug: slugify(e.target.value) } : {}),
                    })
                  }
                />
              </label>
              <label>
                URL
                <span className="av-prefix">
                  <small>anveio.com/calendar/r/</small>
                  <input
                    value={form.slug}
                    maxLength={70}
                    onChange={(e) => {
                      mark(true);
                      update({ slug: e.target.value.toLowerCase() });
                    }}
                  />
                </span>
              </label>
              <label>
                Description
                <textarea
                  value={form.description}
                  maxLength={2000}
                  placeholder="Tell visitors what to expect"
                  onChange={(e) => update({ description: e.target.value })}
                />
              </label>
              <Toggle
                label="Accept responses"
                hint="Anyone with the link can fill out this form."
                checked={form.enabled}
                onChange={(enabled) => update({ enabled })}
              />
              {existing && (
                <div className="av-actions">
                  {deleting && <button onClick={() => remove(false)}>Keep form</button>}
                  <button
                    className="danger"
                    disabled={task.pending}
                    onClick={() =>
                      deleting
                        ? void task.run(async () => {
                            await manage(
                              "routing-forms/" + existing.id,
                              {},
                              "DELETE",
                              existing.version,
                            );
                            done();
                          })
                        : remove(true)
                    }
                  >
                    <Trash2 />
                    {deleting ? "Confirm deletion" : "Delete form"}
                  </button>
                </div>
              )}
            </>
          )}
          {tab === "Questions" && (
            <Fields
              title="Questions"
              hint="Add at least one question. Email answers can fill in the booking form."
              rows={form.fields}
              change={(fields) => update({ fields })}
            />
          )}
          {tab === "Routes" && (
            <>
              <h2>Routes</h2>
              <p>The first matching rule wins. Everyone else goes to the fallback.</p>
              {!hasLinks && (
                <p>Create a reusable link in Links to route visitors into a booking.</p>
              )}
              {form.routes.map((r, i) => (
                <section className="av-stack av-subgroup" key={i}>
                  <div className="av-row">
                    <strong>Rule {i + 1}</strong>
                    <div className="av-actions">
                      <button
                        className="av-icon"
                        aria-label="Move rule up"
                        disabled={!i}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="av-icon"
                        aria-label="Move rule down"
                        disabled={i === form.routes.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown />
                      </button>
                      <button
                        className="av-icon danger"
                        aria-label="Remove rule"
                        onClick={() => update({ routes: form.routes.filter((_, j) => j !== i) })}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                  <label>
                    Rule name
                    <input value={r.name} onChange={(e) => rule(i, { name: e.target.value })} />
                  </label>
                  <ConditionEditor
                    value={r}
                    fields={form.fields.map((f) => ({ field: f.slug, label: f.label }))}
                    change={(v) => rule(i, v)}
                  />
                  <hr />
                  <Destination
                    data={data}
                    action={r.action}
                    change={(action) => rule(i, { action })}
                  />
                </section>
              ))}
              <button
                className="start"
                disabled={!form.fields.length || form.routes.length >= 32}
                onClick={() =>
                  update({
                    routes: [
                      ...form.routes,
                      {
                        name: "Route " + (form.routes.length + 1),
                        matches: "all",
                        conditions: [
                          { field: form.fields[0]!.slug, operator: "equal", values: [] },
                        ],
                        action: hasLinks
                          ? linkAction(data)
                          : { type: "customPageMessage", value: "" },
                      },
                    ],
                  })
                }
              >
                <Plus />
                Add route
              </button>
              <section className="av-stack av-subgroup">
                <h3>Fallback</h3>
                <Destination
                  data={data}
                  action={form.fallback}
                  change={(fallback) => update({ fallback })}
                />
              </section>
            </>
          )}
          {tab === "Test" && <Trial draft={form} />}
          {next && (
            <div className="av-actions end">
              <button onClick={() => select(next)}>
                Next
                <ArrowRight />
              </button>
            </div>
          )}
        </section>
        <aside className="av-surface av-fields">
          <h3>{form.name || "Untitled form"}</h3>
          <small>
            {form.fields.length} {form.fields.length === 1 ? "question" : "questions"}
          </small>
          {form.routes.map((r, i) => (
            <div className="av-stack" key={i}>
              <strong>
                {i + 1}. {r.name}
              </strong>
              <span className="av-line">
                <ArrowRight />
                {routeName(r.action)}
              </span>
            </div>
          ))}
          <hr />
          <strong>Fallback</strong>
          <span className="av-line">
            <ArrowRight />
            {routeName(form.fallback)}
          </span>
        </aside>
      </div>
    </>
  );
}
