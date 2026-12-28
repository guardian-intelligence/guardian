import { useState } from "react";
import { ArrowUp, Plus, Trash2, X } from "lucide-react";
import { manage, useData, useTask } from "./client";
import { ConditionEditor } from "./ConditionEditor";
import type { Dashboard } from "./model";
import type { ContactTag } from "./contacts";
import { ErrorLine, Modal, Toggle } from "./ui";
import {
  actions,
  availableFields,
  timed,
  triggers,
  type Action,
  type Trigger,
  type Workflow,
  type WorkflowDraft,
} from "./workflows";

type InputStep = WorkflowDraft["steps"][number];
function blank(action: Action): InputStep {
  if (action === "add_to_contacts") return { action, tagIds: [] };
  if (action === "webhook") return { action, url: "" };
  if (action === "filter")
    return {
      action,
      matches: "all",
      conditions: [{ field: "attendee.email", operator: "like", values: [] }],
    };
  return {
    action,
    message: {
      subject: "Reminder · {{title}}",
      text: "Hi {{attendee.name}},\n\nYour meeting with {{host}} is coming up on {{time}}.",
    },
  };
}
export function WorkflowEditor({
  existing,
  events,
  done,
  close,
}: {
  existing: Workflow | undefined;
  events: Dashboard["events"];
  done: () => void;
  close: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [all, setAll] = useState(existing?.activation.isActiveOnAllEventTypes ?? true);
  const [ids, setIds] = useState(existing?.activation.activeOnEventTypeIds ?? []);
  const [trigger, setTrigger] = useState<Trigger>(existing?.trigger.type ?? "beforeEvent");
  const [offset, setOffset] = useState<NonNullable<Workflow["trigger"]["offset"]>>(
    existing?.trigger.offset ?? { value: 1, unit: "hour" },
  );
  const [steps, change] = useState<InputStep[]>(existing?.steps ?? [blank("email_attendee")]);
  const [active, enable] = useState(existing?.active ?? true);
  const [remove, confirm] = useState(false);
  const tags = useData<ContactTag[]>("contacts/tags", true);
  const task = useTask();
  const path = existing ? "workflows/" + existing.id : "workflows";
  const fields = availableFields(events.filter((e) => all || ids.includes(e.id)));
  function setStep(index: number, next: InputStep) {
    change(steps.map((step, i) => (index === i ? next : step)));
  }
  const save = () =>
    task.run(async () => {
      const input: WorkflowDraft = {
        name,
        active,
        activation: { isActiveOnAllEventTypes: all, activeOnEventTypeIds: all ? [] : ids },
        trigger: { type: trigger, ...(timed(trigger) ? { offset } : {}) },
        steps: steps.map((step, i) => ({ ...step, stepNumber: i + 1 })),
      };
      await manage(path, input, existing ? "PATCH" : "POST", existing?.version);
      done();
    });
  return (
    <Modal title={existing ? "Edit workflow" : "New workflow"} close={close} wide>
      <form
        className="av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          void save();
        }}
      >
        <label>
          Workflow name
          <input
            required
            maxLength={120}
            placeholder="Meeting reminder"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <Toggle
          label="Active"
          hint="Messages stay in the local outbox. Contact actions update this workspace."
          checked={active}
          onChange={enable}
        />
        <Toggle label="All booking links" checked={all} onChange={setAll} />
        {!all && (
          <div className="av-actions">
            {events.map((e) => (
              <button
                key={e.id}
                type="button"
                aria-pressed={ids.includes(e.id)}
                className={ids.includes(e.id) ? "primary" : ""}
                onClick={() =>
                  setIds(ids.includes(e.id) ? ids.filter((id) => id !== e.id) : [...ids, e.id])
                }
              >
                {e.title}
              </button>
            ))}
            {!events.length && <p>Create a link first.</p>}
          </div>
        )}
        <label>
          Trigger
          <select value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)}>
            {Object.entries(triggers).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        {timed(trigger) && (
          <div className="av-row">
            <label>
              Offset
              <input
                type="number"
                min={1}
                required
                value={offset.value || ""}
                onChange={(e) => setOffset({ ...offset, value: Number(e.target.value) })}
              />
            </label>
            <label>
              Unit
              <select
                value={offset.unit}
                onChange={(e) =>
                  setOffset({ ...offset, unit: e.target.value as typeof offset.unit })
                }
              >
                <option value="minute">Minutes</option>
                <option value="hour">Hours</option>
                <option value="day">Days</option>
              </select>
            </label>
          </div>
        )}
        {steps.map((step, i) => (
          <section key={i} className="av-surface av-fields">
            <div className="av-row">
              <label>
                Step {i + 1}
                <select
                  aria-label={"Step " + (i + 1)}
                  value={step.action}
                  onChange={(e) => setStep(i, blank(e.target.value as Action))}
                >
                  {Object.entries(actions).map(([key, text]) => (
                    <option
                      key={key}
                      value={key}
                      disabled={key === "add_to_contacts" && timed(trigger)}
                    >
                      {text}
                    </option>
                  ))}
                </select>
              </label>
              {i > 0 && (
                <button
                  type="button"
                  className="av-icon"
                  aria-label="Move up"
                  onClick={() => {
                    const a = [...steps];
                    a[i] = a[i - 1]!;
                    a[i - 1] = step;
                    change(a);
                  }}
                >
                  <ArrowUp />
                </button>
              )}
              {steps.length > 1 && (
                <button
                  type="button"
                  className="av-icon"
                  aria-label="Remove step"
                  onClick={() => change(steps.filter((_, j) => i !== j))}
                >
                  <X />
                </button>
              )}
            </div>
            {step.action === "filter" ? (
              <ConditionEditor
                value={{
                  matches: step.matches ?? "all",
                  conditions: step.conditions.map((c) => ({ ...c, values: c.values ?? [] })),
                }}
                fields={fields}
                change={(g) => setStep(i, { ...step, ...g })}
              />
            ) : step.action === "webhook" ? (
              <label>
                Destination URL
                <input
                  type="url"
                  required
                  placeholder="https://example.test/updates"
                  value={step.url}
                  onChange={(e) => setStep(i, { ...step, url: e.target.value })}
                />
              </label>
            ) : step.action === "add_to_contacts" ? (
              <div className="av-stack">
                <p>Save the attendee locally. Apply any selected tags.</p>
                <div className="av-actions">
                  {tags.data?.map((t) => {
                    const on = step.tagIds?.includes(t.id);
                    return (
                      <button
                        type="button"
                        key={t.id}
                        className={on ? "primary" : ""}
                        aria-pressed={!!on}
                        onClick={() =>
                          setStep(i, {
                            ...step,
                            tagIds: on
                              ? step.tagIds?.filter((id) => id !== t.id)
                              : [...(step.tagIds ?? []), t.id],
                          })
                        }
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {step.action === "email_address" && (
                  <label>
                    Recipient
                    <input
                      type="email"
                      required
                      value={step.recipient ?? ""}
                      onChange={(e) => setStep(i, { ...step, recipient: e.target.value })}
                    />
                  </label>
                )}
                {step.action.startsWith("email") && (
                  <label>
                    Subject
                    <input
                      value={step.message.subject ?? ""}
                      maxLength={240}
                      onChange={(e) =>
                        setStep(i, {
                          ...step,
                          message: { ...step.message, subject: e.target.value },
                        })
                      }
                    />
                  </label>
                )}
                <label>
                  Message
                  <textarea
                    required
                    rows={4}
                    value={step.message.text ?? step.message.html ?? ""}
                    onChange={(e) =>
                      setStep(i, {
                        ...step,
                        message: { subject: step.message.subject, text: e.target.value },
                      })
                    }
                  />
                </label>
                <select
                  aria-label="Add a variable"
                  value=""
                  onChange={(e) =>
                    setStep(i, {
                      ...step,
                      message: {
                        subject: step.message.subject,
                        text:
                          (step.message.text ?? step.message.html ?? "") +
                          "{{" +
                          e.target.value +
                          "}}",
                      },
                    })
                  }
                >
                  <option value="">Add a variable…</option>
                  {[...fields, { field: "time", label: "Meeting date and time" }].map((f) => (
                    <option key={f.field} value={f.field}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </>
            )}
          </section>
        ))}
        <button
          type="button"
          className="start"
          disabled={steps.length >= 20}
          onClick={() => change([...steps, blank("email_host")])}
        >
          <Plus />
          Add step
        </button>
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-row">
          {existing && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                remove
                  ? task.run(async () => {
                      await manage(path, {}, "DELETE", existing.version);
                      done();
                    })
                  : confirm(true)
              }
            >
              <Trash2 />
              {remove ? "Confirm deletion" : "Delete"}
            </button>
          )}
          <button className="primary" disabled={task.pending}>
            Save workflow
          </button>
        </div>
      </form>
    </Modal>
  );
}
