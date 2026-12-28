import { useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Download,
  FileUp,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api, local, manage, useData, useTask } from "./client";
import { apiBase, type CalendarSourcesView, prefix } from "./model";
import type { CalendarInfo, ConnectionSummary } from "./calendarModel";
import { GoogleCopies } from "./GoogleCopies";
import { CalendarEntries } from "./CalendarEntries";
import { SourceEditor } from "./CalendarSourceEditor";
import { ErrorLine, Loading, Modal, PageError, Toggle, Title } from "./ui";
import { today } from "./time";
type Props = { data: CalendarSourcesView; refresh: () => void };
type Selection = { action: "file" | "local" | "entries" | "remove"; calendar?: CalendarInfo };
const identity = (c: CalendarInfo) => ({ externalId: c.id, integration: c.integration });
function GoogleCheck() {
  const { run, error, pending } = useTask();
  const [checked, record] = useState(false);
  return (
    <div>
      <button
        disabled={pending}
        onClick={() =>
          void run(async () => {
            record(false);
            const response = await api<{ connected: boolean }>("calendars/google/check", {
              owner: true,
            });
            if (!response.connected) throw new Error("The calendar is no longer connected.");
            record(true);
          })
        }
      >
        <RefreshCw />
        {pending ? "Checking…" : "Check connection"}
      </button>
      {checked && <p role="status">Busy times are available.</p>}
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}
export function ConnectionsPage({ data, refresh }: Props) {
  const summary = useData<ConnectionSummary>("calendars", true);
  const [editing, change] = useState<Selection>();
  const task = useTask();
  function close() {
    change(undefined);
  }
  function reload() {
    summary.refresh();
    refresh();
  }
  function done() {
    close();
    reload();
  }
  if (summary.error) return <PageError error={summary.error} reload={summary.refresh} />;
  if (!summary.data) return <Loading />;
  const { connectedCalendars: sources, destinationCalendar: destination } = summary.data;
  const target = editing?.calendar;
  function download(c: CalendarInfo) {
    void task.run(async () => {
      const file = await api<{ ical: string }>("calendars/" + c.id + "/export", { owner: true });
      const href = URL.createObjectURL(
        new Blob([file.ical], { type: "text/calendar;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = href;
      a.download = c.name + ".ics";
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10000);
    });
  }
  return (
    <div className="av-narrow">
      <Title
        heading="Calendars"
        sub="Connect local calendars, choose where bookings go and manage conflict checks."
      >
        <button onClick={() => change({ action: "local" })}>
          <CalendarPlus />
          New calendar
        </button>
        <button className="primary" onClick={() => change({ action: "file" })}>
          <FileUp />
          Import .ics
        </button>
      </Title>
      <div className="av-stack">
        {summary.data.privateCopies === "google" && <GoogleCopies zone={data.profile.timeZone} />}
        <section className="av-fields av-surface">
          <h2>Calendar connections</h2>
          <p>
            File imports store only busy times in your workspace. Refresh the file to pick up
            changes.
          </p>
          {summary.data.externalConflictCheck === "google" && (
            <div className="av-stack">
              <hr />
              <div className="av-row av-wrap">
                <div className="av-actions">
                  <CalendarDays />
                  <strong>Google Calendar</strong>
                  <span className="av-badge">
                    {summary.data.googleSync === undefined ? "Read only" : "Automatic"}
                  </span>
                </div>
                <small>Always checked</small>
              </div>
              <small>
                {summary.data.googleSync === undefined
                  ? "Personal bookings check busy times before saving. Anveio can’t change events on this calendar."
                  : "Anveio checks for conflicts and adds confirmed meetings to your primary Google Calendar. Guests receive no email."}
              </small>
              {summary.data.googleSync === false && (
                <p role="alert">A Google Calendar update needs attention. Anveio will retry.</p>
              )}
              <GoogleCheck />
            </div>
          )}
          {sources.map((c) => (
            <div className="av-stack" key={c.id}>
              <hr />
              <div className="av-row av-wrap">
                <div className="av-actions">
                  <CalendarDays />
                  <strong>{c.name}</strong>
                  {c.primary && <span className="av-badge">Primary</span>}
                  {c.readOnly && <span className="av-badge">iCalendar</span>}
                </div>
                {c.primary ? (
                  <small>Always checked</small>
                ) : (
                  <Toggle
                    label="Check for conflicts"
                    checked={c.selected}
                    onChange={(yes) =>
                      void task.run(async () => {
                        const id = identity(c);
                        if (yes) await manage("selected-calendars", id, "POST", c.version);
                        else
                          await manage(
                            "selected-calendars?" + new URLSearchParams(id),
                            {},
                            "DELETE",
                            c.version,
                          );
                        reload();
                      })
                    }
                  />
                )}
              </div>
              <small>
                {c.timeZone.replaceAll("_", " ")} ·{" "}
                {data.schedules.find((s) => s.id === c.scheduleId)?.name ?? "All schedules"} ·{" "}
                {c.count}{" "}
                {c.readOnly
                  ? c.count === 1
                    ? "busy interval"
                    : "busy intervals"
                  : c.count === 1
                    ? "active entry"
                    : "active entries"}
              </small>
              {c.readOnly && (
                <small>
                  Imported {new Date(c.importedAt ?? c.updatedAt).toLocaleString()}
                  {c.through ? " · Repeats through " + c.through : ""}
                </small>
              )}
              {c.through && c.selected && c.through >= today(c.timeZone) && (
                <small>Refresh before {c.through} to keep later dates open for booking.</small>
              )}
              {c.through && c.selected && c.through < today(c.timeZone) && (
                <ErrorLine>
                  Booking is paused for the affected schedules. Refresh this file to check future
                  times.
                </ErrorLine>
              )}
              <div className="av-actions">
                <button onClick={() => change({ action: "entries", calendar: c })}>
                  {c.readOnly ? "View busy times" : "View entries"}
                </button>
                {c.readOnly ? (
                  <button onClick={() => change({ action: "file", calendar: c })}>
                    <RefreshCw />
                    Refresh file
                  </button>
                ) : (
                  <button onClick={() => download(c)} disabled={task.pending}>
                    <Download />
                    Export .ics
                  </button>
                )}
                {!c.primary && (
                  <>
                    <button
                      className="av-icon"
                      title="Edit calendar"
                      aria-label={"Edit " + c.name}
                      onClick={() => change({ action: "local", calendar: c })}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="av-icon quiet danger"
                      title="Remove calendar"
                      aria-label={"Remove " + c.name}
                      onClick={() => {
                        task.setError("");
                        change({ action: "remove", calendar: c });
                      }}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </section>
        <div className="av-surface av-fields">
          <h2>Destination calendar</h2>
          <label>
            Add new bookings to
            <select
              value={destination.id}
              disabled={task.pending}
              onChange={(e) =>
                void task.run(async () => {
                  const source = sources.find((x) => x.id === e.target.value)!;
                  await manage("destination-calendars", identity(source), "PUT");
                  reload();
                })
              }
            >
              {sources
                .filter((c) => !c.readOnly)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <small>
            Existing bookings stay on their original calendar. Anveio always checks bookings for
            conflicts.
          </small>
        </div>
        <div className="av-fields av-surface">
          <div className="av-row">
            <div>
              <h2>Webhooks</h2>
              <p>Inspect event payloads in the local outbox.</p>
            </div>
            <a className="av-btn" href={prefix + "/workflows?tab=webhooks"}>
              Manage
              <ArrowUpRight />
            </a>
          </div>
          <div className="av-row">
            <div>
              <h2>Calendar API</h2>
              <p>
                {local()
                  ? "Use this preview with test data only."
                  : "Connect your own tools to this calendar."}
              </p>
            </div>
            <a
              className="av-btn"
              href={apiBase + "/openapi.json"}
              download="anveio-calendar-v2.json"
              aria-label="Download OpenAPI 3.1"
            >
              OpenAPI 3.1
              <Download />
            </a>
          </div>
        </div>
        {editing?.action !== "remove" && <ErrorLine>{task.error}</ErrorLine>}
      </div>
      {editing && (editing.action === "file" || editing.action === "local") && (
        <SourceEditor
          data={data}
          close={close}
          done={done}
          existing={target}
          importing={editing.action === "file"}
        />
      )}
      {target && editing?.action === "entries" && (
        <CalendarEntries source={target} close={close} done={reload} />
      )}
      {target && editing?.action === "remove" && (
        <Modal title={"Remove " + target.name + "?"} close={close}>
          <div className="av-stack">
            <p>
              Remove this local calendar and its conflict checks. Nothing changes on another
              service.
            </p>
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-actions end">
              <button onClick={close}>Keep calendar</button>
              <button
                className="danger"
                disabled={task.pending}
                onClick={() =>
                  void task.run(async () => {
                    await manage(
                      "calendars/" + target.integration + "/disconnect",
                      { id: target.id },
                      "POST",
                      target.version,
                    );
                    done();
                  })
                }
              >
                Remove calendar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
