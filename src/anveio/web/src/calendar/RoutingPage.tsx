import { clipText } from "./clipText";
import { useState } from "react";
import { ArrowRight, ChevronRight, Copy, Plus, Route } from "lucide-react";
import { absolute, api, manage, useData, useTask } from "./client";
import { prefix, type Dashboard } from "./model";
import type { Answers } from "./conditions";
import type { FormPublic, FormResult, RoutingForm } from "./routingModel";
import {
  Avatar,
  Brand,
  CopyButton,
  ErrorLine,
  Loading,
  OpenLink,
  PageError,
  Title,
  Toggle,
} from "./ui";
import { QuestionInputs } from "./QuestionsUI";
import { Booker } from "./Booker";
import { RoutingEditor } from "./RoutingEditor";
import { RoutingResponses } from "./RoutingResponses";

const formUrl = (slug: string) => prefix + "/r/" + slug;
function remember(key: string, id?: string) {
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
    /* The current page works without storage. */
  }
}

export function PublicForm({ slug }: { slug: string }) {
  const key = "anveio.calendar.route." + slug;
  const [saved, restore] = useState(() => {
    try {
      const id = sessionStorage.getItem(key);
      return id && /^[0-9a-f-]{36}$/.test(id) ? id : "";
    } catch {
      return "";
    }
  });
  const { data, error, refresh } = useData<FormPublic>("r/" + slug, false, undefined, saved);
  const [answers, setAnswers] = useState<Answers>({});
  const [result, setResult] = useState<FormResult>();
  const task = useTask();
  if (error) return <PageError error={error} reload={refresh} />;
  if (!data) return <Loading />;
  const previous = result && "info" in result ? result.info : data.previous;
  const reference = result && "routing" in result ? result.routing.responseId : saved;
  function reset() {
    remember(key);
    setResult(undefined);
    restore("");
    task.setError("");
  }
  if (previous && reference) {
    const email = data.fields.find((f) => f.type === "email");
    const name = data.fields.find(
      (f) => f.type === "text" && /^(full name|your name|name)$/i.test(f.label),
    );
    return (
      <Booker
        info={previous}
        handoff={{
          id: reference,
          email: email ? String(answers[email.slug] ?? "") : undefined,
          name: name ? String(answers[name.slug] ?? "") : undefined,
        }}
        leave={reset}
      />
    );
  }
  return (
    <main className="av-visitor" data-theme={data.theme}>
      <section className="av-route-form av-surface av-fields">
        <div className="av-stack">
          <div className="av-actions">
            <Avatar name={data.organizerName} />
            <strong>{data.organizerName}</strong>
          </div>
          <h1>{data.name}</h1>
          {data.description && !result && <p className="av-text">{data.description}</p>}
        </div>
        {result ? (
          <div className="av-stack" role="status">
            {"routingCustomMessage" in result ? (
              <p className="av-text">{result.routingCustomMessage}</p>
            ) : "routingExternalRedirectUrl" in result ? (
              <>
                <p>The organizer has provided a next step on another site.</p>
                <a
                  className="av-btn primary"
                  href={result.routingExternalRedirectUrl}
                  rel="noreferrer noopener"
                >
                  Continue to {new URL(result.routingExternalRedirectUrl).hostname}
                  <ArrowRight />
                </a>
              </>
            ) : null}
            <button className="quiet" onClick={reset}>
              Back to form
            </button>
          </div>
        ) : (
          <form
            className="av-stack"
            onSubmit={(e) => {
              e.preventDefault();
              void task.run(async () => {
                const action = await api<FormResult>("r/" + slug, {
                  body: { version: data.version, answers },
                });
                remember(key, "routing" in action ? action.routing.responseId : undefined);
                setResult(action);
                window.scrollTo({ top: 0, behavior: "instant" });
              });
            }}
          >
            <QuestionInputs fields={data.fields} answers={answers} setAnswers={setAnswers} />
            <small>The organizer will see your answers even if you don’t book.</small>
            <ErrorLine>{task.error}</ErrorLine>
            {task.error && (
              <button type="button" onClick={refresh}>
                Reload form
              </button>
            )}
            <div className="av-actions end">
              <button className="primary" disabled={task.pending}>
                Continue
                <ArrowRight />
              </button>
            </div>
          </form>
        )}
      </section>
      <footer>
        <Brand />
      </footer>
    </main>
  );
}

export function RoutingPage({ data }: { data: Dashboard }) {
  const { data: forms, refresh, error } = useData<RoutingForm[]>("routing-forms", true);
  const [editing, edit] = useState<RoutingForm | "new">();
  const [response, show] = useState<RoutingForm>();
  const [search, setSearch] = useState("");
  const task = useTask();
  if (error) return <PageError error={error} reload={refresh} />;
  if (!forms) return <Loading />;
  if (editing)
    return (
      <RoutingEditor
        data={data}
        existing={editing === "new" ? undefined : editing}
        close={() => edit(undefined)}
        done={() => {
          edit(undefined);
          setSearch("");
          refresh();
        }}
      />
    );
  if (response)
    return (
      <RoutingResponses
        form={response}
        zone={data.profile.timeZone}
        close={() => show(undefined)}
      />
    );
  const items = forms.filter((f) =>
    (f.name + " " + f.slug).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <Title
        heading="Routing"
        sub="Ask a few questions and send each visitor to the right booking page."
      >
        {forms.length > 0 && (
          <input
            className="av-auto"
            type="search"
            aria-label="Search forms"
            placeholder="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        <button className="primary" onClick={() => edit("new")}>
          <Plus />
          New form
        </button>
      </Title>
      <ErrorLine>{task.error}</ErrorLine>
      {!items.length ? (
        <div className="av-surface av-empty">
          <Route />
          <h2>{forms.length ? "No matching forms" : "Create your first routing form"}</h2>
          {!forms.length && (
            <>
              <p>Choose a booking link, a custom message or another website for each answer.</p>
              <button onClick={() => edit("new")}>Create form</button>
            </>
          )}
        </div>
      ) : (
        <section className="av-surface av-rows">
          {items.map((form) => (
            <div className="av-item" key={form.id}>
              <div className="av-item-body">
                <button className="quiet start" onClick={() => edit(form)}>
                  <strong>{form.name}</strong>
                  <ChevronRight />
                </button>
                <small>
                  {formUrl(form.slug)} · {form.fields.length} questions · {form.routes.length} rules
                </small>
              </div>
              <div className="av-actions">
                <button onClick={() => show(form)}>Responses</button>
                <Toggle
                  label={form.enabled ? "Live" : "Paused"}
                  checked={form.enabled}
                  onChange={(enabled) =>
                    void task.run(async () => {
                      await manage("routing-forms/" + form.id, { enabled }, "PATCH", form.version);
                      refresh();
                    })
                  }
                />
                {form.enabled && (
                  <>
                    <OpenLink href={formUrl(form.slug)} compact />
                    <CopyButton text={absolute(formUrl(form.slug))} compact />
                  </>
                )}
                <button
                  className="av-icon"
                  aria-label="Duplicate form"
                  title="Duplicate form"
                  onClick={() =>
                    void task.run(async () => {
                      const { name, slug, description, fields, routes, fallback } = form;
                      let index = 2;
                      const base = slug.slice(0, 60).replace(/-$/, "");
                      while (forms.some((f) => f.slug === base + "-" + index)) index++;
                      await manage("routing-forms", {
                        name: clipText(name, 106) + " (copy)",
                        slug: base + "-" + index,
                        description,
                        fields,
                        routes,
                        fallback,
                        enabled: false,
                      });
                      refresh();
                    })
                  }
                >
                  <Copy />
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
