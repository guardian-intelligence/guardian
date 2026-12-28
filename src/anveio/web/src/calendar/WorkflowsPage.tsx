import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import {
  Inbox,
  Plus,
  RefreshCw,
  Trash2,
  Webhook as HookIcon,
  Workflow as FlowIcon,
} from "lucide-react";
import { manage, useData, useTask } from "./client";
import type { Dashboard } from "./model";
import { ErrorLine, Loading, Modal, Segments, Title, Toggle } from "./ui";
import { WorkflowEditor } from "./WorkflowEditor";
import {
  actions,
  hookTriggers,
  triggers,
  type Delivery,
  type HookTrigger,
  type Webhook,
  type Workflow,
} from "./workflows";
import { clock, dateIn, dayLabel } from "./time";

type Tab = "workflows" | "webhooks" | "outbox";
type Entry = Delivery & { status: "cancelled" | "scheduled" | "preview" };
const label = (value: string) => value.replaceAll("_", " ").toLowerCase();
const hookPath = (scope: string | null) =>
  scope ? "event-types/" + scope + "/webhooks" : "webhooks";
function WebhookEditor({
  existing,
  events,
  done,
  close,
  initial,
}: {
  existing: Webhook | undefined;
  events: Dashboard["events"];
  done: () => void;
  close: () => void;
  initial: string;
}) {
  const [scope, select] = useState(existing?.eventTypeId ?? initial);
  const [url, setUrl] = useState(existing?.subscriberUrl ?? "");
  const [template, setTemplate] = useState(existing?.payloadTemplate ?? "");
  const [active, enable] = useState(existing?.active ?? true);
  const [selected, choose] = useState<HookTrigger[]>(existing?.triggers ?? ["BOOKING_CREATED"]);
  const [remove, confirm] = useState(false);
  const task = useTask();
  const path = hookPath(scope) + (existing ? "/" + existing.id : "");
  return (
    <Modal title={existing ? "Edit webhook" : "New webhook"} close={close} wide>
      <form
        className="av-fields"
        onSubmit={(e) => {
          e.preventDefault();
          void task.run(async () => {
            await manage(
              path,
              { active, subscriberUrl: url, payloadTemplate: template, triggers: selected },
              existing ? "PATCH" : "POST",
              existing?.version,
            );
            done();
          });
        }}
      >
        <Toggle
          label="Active"
          checked={active}
          onChange={enable}
          hint="Inspect payloads locally. No HTTP requests will be sent."
        />
        <label>
          Subscriber URL
          <input
            type="url"
            value={url}
            required
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.test/updates"
          />
        </label>
        <small>Use an HTTPS destination without credentials or query parameters.</small>
        <label>
          Booking link
          <select
            disabled={!!existing}
            value={scope}
            onChange={(e) => {
              select(e.target.value);
              if (e.target.value)
                choose(
                  selected.filter((t) => t.startsWith("BOOKING_") || t.startsWith("MEETING_")),
                );
            }}
          >
            <option value="">All links</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </select>
        </label>
        <h3>Triggers</h3>
        <div className="av-trigger-grid">
          {hookTriggers
            .filter((t) => !scope || t.startsWith("BOOKING_") || t.startsWith("MEETING_"))
            .map((t) => (
              <label key={t} className="av-check">
                <input
                  type="checkbox"
                  checked={selected.includes(t)}
                  onChange={(e) =>
                    choose(e.target.checked ? [...selected, t] : selected.filter((x) => x !== t))
                  }
                />
                {label(t)}
              </label>
            ))}
        </div>
        <label>
          Payload template
          <textarea
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            placeholder="Leave blank for the default JSON payload"
            rows={3}
          />
        </label>
        <p>Optional text variables include {"{{trigger}}, {{title}} and {{start}}"}.</p>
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
          <button className="primary" disabled={!selected.length || task.pending}>
            Save webhook
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function WorkflowsPage({ data }: { data: Dashboard }) {
  const h24 = useOwner24HourTime();
  const params = new URLSearchParams(location.search);
  const [tab, select] = useState<Tab>(params.get("tab") === "webhooks" ? "webhooks" : "workflows");
  const [scope, setScope] = useState(
    data.events.find((e) => e.id === params.get("link"))?.id ?? "",
  );
  const [status, filter] = useState("");
  const [draft, edit] = useState<string>();
  const [entry, inspect] = useState<Entry>();
  const flows = useData<Workflow[]>(
    tab === "workflows" ? "workflows" + (scope ? "?eventTypeId=" + scope : "") : "",
    true,
  );
  const hooks = useData<Webhook[]>(tab === "webhooks" ? hookPath(scope) : "", true);
  const previews = useData<Entry[]>(
    tab === "outbox" ? "outbox?limit=250&status=" + status : "",
    true,
  );
  const current = tab === "workflows" ? flows : tab === "webhooks" ? hooks : previews;
  const close = () => edit(undefined);
  const done = () => {
    current.refresh();
    close();
  };
  const task = useTask();
  const zone = data.profile.timeZone;
  return (
    <>
      <Title heading="Workflows" sub="Set up booking rules and inspect what they produce locally.">
        {tab !== "outbox" && (
          <button className="primary" onClick={() => edit("new")}>
            <Plus />
            {tab === "workflows" ? "New workflow" : "New webhook"}
          </button>
        )}
      </Title>
      <div className="av-stack">
        <div className="av-row av-wrap">
          <Segments<Tab>
            label="Workflow tools"
            values={[
              ["workflows", "Rules"],
              ["webhooks", "Webhooks"],
              ["outbox", "Local outbox"],
            ]}
            value={tab}
            choose={select}
          />
          {tab !== "outbox" ? (
            <select
              className="av-auto"
              aria-label="Show workflows for"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="">{tab === "workflows" ? "All links" : "Workspace webhooks"}</option>
              {data.events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          ) : (
            <div className="av-actions">
              <select
                className="av-auto"
                aria-label="Outbox status"
                value={status}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All previews</option>
                <option value="scheduled">Scheduled</option>
                <option value="preview">Due</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <button className="av-icon" aria-label="Refresh previews" onClick={previews.refresh}>
                <RefreshCw />
              </button>
            </div>
          )}
        </div>
        <p>Messages stay here for review. Nothing is sent to guests or external services.</p>
        <ErrorLine>{task.error || current.error}</ErrorLine>
        {!current.data && !current.error && <Loading />}
        {current.data?.length === 0 && (
          <div className="av-surface av-empty">
            {tab === "workflows" ? (
              <>
                <FlowIcon />
                <h2>Build your first workflow</h2>
                <p>Prepare a reminder, follow up after a meeting or save new contacts.</p>
              </>
            ) : tab === "webhooks" ? (
              <>
                <HookIcon />
                <h2>No webhook subscriptions here</h2>
                <p>Preview event payloads for a destination.</p>
              </>
            ) : (
              <>
                <Inbox />
                <h2>No previews yet</h2>
                <p>New activity that matches your rules will appear here.</p>
              </>
            )}
          </div>
        )}
        {!!current.data?.length && (
          <section className="av-surface av-rows">
            {tab === "workflows" &&
              flows.data?.map((w) => (
                <div className="av-item" key={w.id}>
                  <div className="av-item-body">
                    <strong>{w.name}</strong>
                    <p>
                      {triggers[w.trigger.type]}
                      {w.trigger.offset &&
                        " · " +
                          w.trigger.offset.value +
                          " " +
                          w.trigger.offset.unit +
                          (w.trigger.offset.value === 1 ? "" : "s")}
                    </p>
                    <small>{w.steps.map((step) => actions[step.action]).join(" → ")}</small>
                  </div>
                  <div className="av-actions">
                    <Toggle
                      label="Active"
                      checked={w.active}
                      onChange={(active) =>
                        void task.run(async () => {
                          await manage("workflows/" + w.id, { active }, "PATCH", w.version);
                          flows.refresh();
                        })
                      }
                    />
                    <button onClick={() => edit(w.id)}>Edit</button>
                  </div>
                </div>
              ))}
            {tab === "webhooks" &&
              hooks.data?.map((h) => (
                <div className="av-item" key={h.id}>
                  <div className="av-item-body">
                    <strong>{h.subscriberUrl}</strong>
                    <p>{h.triggers.map(label).join(", ")}</p>
                  </div>
                  <div className="av-actions">
                    <Toggle
                      label="Active"
                      checked={h.active}
                      onChange={(active) =>
                        void task.run(async () => {
                          await manage(
                            hookPath(scope) + "/" + h.id,
                            { active },
                            "PATCH",
                            h.version,
                          );
                          hooks.refresh();
                        })
                      }
                    />
                    <button onClick={() => edit(h.id)}>Edit</button>
                  </div>
                </div>
              ))}
            {tab === "outbox" &&
              previews.data?.map((d) => (
                <button key={d.id} className="av-item" onClick={() => inspect(d)}>
                  <div className="av-item-body">
                    <strong>{d.subject || d.sourceName}</strong>
                    <p>
                      {label(d.action)} · {d.target}
                    </p>
                    <small>
                      {dayLabel(dateIn(d.dueAt, zone))} · {clock(d.dueAt, zone, h24, true)}
                    </small>
                  </div>
                  <span>{d.status === "preview" ? "Local preview" : d.status}</span>
                </button>
              ))}
          </section>
        )}
      </div>
      {draft && tab === "workflows" && (
        <WorkflowEditor
          events={data.events}
          existing={flows.data?.find((w) => w.id === draft)}
          done={done}
          close={close}
        />
      )}
      {draft && tab === "webhooks" && (
        <WebhookEditor
          events={data.events}
          initial={scope}
          existing={hooks.data?.find((h) => h.id === draft)}
          done={done}
          close={close}
        />
      )}
      {entry && (
        <Modal title="Local preview" close={() => inspect(undefined)}>
          <div className="av-fields">
            <p>
              {entry.sourceName} · {entry.status}
            </p>
            <h3>{entry.subject}</h3>
            <p>{entry.target}</p>
            <small>
              {dayLabel(dateIn(entry.dueAt, zone), "full")} · {clock(entry.dueAt, zone, h24, true)}
            </small>
            <pre className="av-payload">{entry.content}</pre>
          </div>
        </Modal>
      )}
    </>
  );
}
