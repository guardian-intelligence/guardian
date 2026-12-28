import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { draft } from "./events";
import type { ConnectionSummary } from "./calendarModel";
import { inviteTextFor, orgTemplate, personalize, type InviteText } from "./inviteText";
import type { PreferencesView } from "./model";
import { manage, useData, useTask } from "./client";
import { ErrorLine, Modal, Toggle } from "./ui";
type Draft = ReturnType<typeof draft>;
type Props = { e: Draft; update: (p: Partial<Draft>) => void };

export function LinkDestination({ e, update }: Props) {
  const { data, error } = useData<ConnectionSummary>("calendars", true);
  const dest = e.destinationCalendar?.externalId ?? "";
  return (
    <>
      <label>
        Add to calendar
        <select
          disabled={!data}
          value={dest}
          onChange={(ev) =>
            update({
              destinationCalendar: ev.target.value
                ? { integration: "anveio", externalId: ev.target.value }
                : null,
            })
          }
        >
          <option value="">Host default{data ? " · " + data.destinationCalendar.name : ""}</option>
          <option value="none">No destination calendar</option>
          {data?.connectedCalendars
            .filter((c) => !c.readOnly)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      </label>
      {dest === "none" && (
        <small>
          Bookings will still block your time on Anveio. They won’t appear in host calendar exports.
        </small>
      )}
      <ErrorLine>{error}</ErrorLine>
    </>
  );
}
export function CalendarPrivacy({ e, update }: Props) {
  const [addresses, edit] = useState((e.defaultGuests ?? []).join(", "));
  return (
    <>
      <Toggle
        label="Private host notes"
        checked={!!e.privateNoteEnabled}
        hint="Add a reminder to the host’s calendar file only. Guests never see this text."
        onChange={(privateNoteEnabled) => update({ privateNoteEnabled })}
      />
      {e.privateNoteEnabled && (
        <div className="av-stack av-subgroup">
          <label>
            Private note template
            <textarea
              value={e.privateNoteTemplate}
              maxLength={2000}
              rows={3}
              placeholder="Prepare for {Scheduler} · {Link title}"
              onChange={(ev) => update({ privateNoteTemplate: ev.target.value })}
            />
          </label>
          <label>
            Host calendar file
            <select
              value={e.privateNoteMode ?? "duplicate_event"}
              onChange={(ev) =>
                update({ privateNoteMode: ev.target.value as Draft["privateNoteMode"] })
              }
            >
              <option value="duplicate_event">Additional private event</option>
              <option value="separate_events">Include in the host description</option>
            </select>
          </label>
          <small>
            Use a question identifier in braces to include its answer. Keep your host calendar file
            private.
          </small>
        </div>
      )}
      {e.seats ? (
        <p>Default guests aren’t added to seat bookings.</p>
      ) : (
        <label>
          Default guests
          <textarea
            rows={2}
            placeholder="team@example.com"
            value={addresses}
            onChange={(ev) => {
              edit(ev.target.value);
              update({ defaultGuests: ev.target.value.split(/[\s,]+/).filter(Boolean) });
            }}
          />
          <small>
            Up to ten email addresses, separated by commas or line breaks. No invitations will be
            sent.
          </small>
        </label>
      )}
      <Toggle
        label="Hide notes in calendar files"
        checked={!!e.hideCalendarNotes}
        onChange={(hideCalendarNotes) => update({ hideCalendarNotes })}
      />
      <Toggle
        label="Hide answers in calendar files"
        checked={!!e.hideCalendarAnswers}
        onChange={(hideCalendarAnswers) => update({ hideCalendarAnswers })}
      />
      <Toggle
        label="Hide event details on shared calendars"
        hint="Only “Busy” will appear in the host export. Private reminders will stay in Bookings."
        checked={!!e.hideCalendarEventDetails}
        onChange={(hideCalendarEventDetails) => update({ hideCalendarEventDetails })}
      />
      <small>Anveio never includes your organizer email in guest calendar files.</small>
    </>
  );
}

export function CalendarName({ e, update, host }: Props & { host: string }) {
  const [open, show] = useState(false);
  const [text, set] = useState(e.customName ?? "");
  const input = useRef<HTMLInputElement>(null);
  const base = [
    "Link title",
    "Event duration",
    "Organiser",
    "Organiser first name",
    "Scheduler",
    "Scheduler first name",
    "Scheduler last name",
    "Location",
  ];
  const preview = personalize(text || "{Link title}", {
    LINK_TITLE: e.title,
    EVENT_DURATION: e.lengthInMinutes + " min",
    ORGANISER: host,
    ORGANISER_FIRST_NAME: host.split(" ")[0]!,
    SCHEDULER: "Alex Lee",
    SCHEDULER_FIRST_NAME: "Alex",
    SCHEDULER_LAST_NAME: "Lee",
    LOCATION: e.location || "Meeting room",
    ...Object.fromEntries(e.bookingFields.map((q) => [q.slug.toUpperCase(), q.label])),
    NAME: "Alex Lee",
    EMAIL: "alex@example.test",
    NOTES: "Guest notes",
    GUESTS: "Additional guests",
  });
  const variables = [
    ...new Set([
      ...base,
      "name",
      "email",
      "notes",
      "guests",
      ...e.bookingFields.map((q) => q.slug),
    ]),
  ];
  return (
    <>
      <div className="av-row">
        <div>
          <h3>Calendar title</h3>
          <p className="av-description">{e.customName || e.title}</p>
        </div>
        <button
          onClick={() => {
            set(e.customName ?? "");
            show(true);
          }}
        >
          <Pencil /> Edit title
        </button>
      </div>
      {open && (
        <Modal title="Calendar title" close={() => show(false)}>
          <div className="av-stack">
            <label>
              Title template
              <input
                ref={input}
                placeholder="{Link title}"
                maxLength={500}
                value={text}
                onChange={(ev) => set(ev.target.value)}
              />
            </label>
            <small>Insert a variable at the cursor</small>
            <div className="av-actions">
              {variables.map((token) => (
                <button
                  className="av-chip"
                  key={token}
                  onClick={() => {
                    const el = input.current;
                    if (!el) return;
                    const start = el.selectionStart ?? text.length;
                    const next =
                      text.slice(0, start) +
                      "{" +
                      token +
                      "}" +
                      text.slice(el.selectionEnd ?? start);
                    if (next.length > 500) return;
                    set(next);
                    el.focus();
                    requestAnimationFrame(() =>
                      el.setSelectionRange(start + token.length + 2, start + token.length + 2),
                    );
                  }}
                >
                  {token}
                </button>
              ))}
            </div>
            <div className="av-subgroup">
              <small>Example calendar entry</small>
              <p className="av-description">{preview}</p>
            </div>
            <div className="av-actions end">
              <button onClick={() => show(false)}>Cancel</button>
              <button
                className="primary"
                onClick={() => {
                  update({ customName: text });
                  show(false);
                }}
              >
                Apply title
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function WorkspaceInvites({
  data,
  refresh,
}: {
  data: PreferencesView;
  refresh: () => void;
}) {
  const current = data.inviteRules.find((x) => x.id === orgTemplate);
  const [version, newVersion] = useState(current?.version ?? 0);
  const [config, change] = useState<InviteText>(() => inviteTextFor(data, orgTemplate));
  const [saved, mark] = useState(false);
  const task = useTask();
  return (
    <details className="av-subgroup">
      <summary>Default calendar descriptions</summary>
      <div className="av-stack">
        <p>
          Set host and guest defaults for links that inherit the workspace description. No messages
          will be sent.
        </p>
        {(["host", "guest"] as const).map((side) => {
          const active = config[side];
          const label = side === "host" ? "Host" : "Guest";
          function set(patch: Partial<InviteText["host"]>) {
            change({ ...config, [side]: { ...active, ...patch } });
            mark(false);
          }
          return (
            <div key={side} className="av-stack">
              <Toggle
                label={label + " default template"}
                checked={active.mode === "custom"}
                onChange={(yes) => set({ mode: yes ? "custom" : "inherit" })}
              />
              {active.mode === "custom" && (
                <label>
                  {label} description
                  <textarea
                    rows={4}
                    maxLength={5000}
                    value={active.template}
                    placeholder="Meeting with {Scheduler} at {EVENT_TIME}"
                    onChange={(ev) => set({ template: ev.target.value })}
                  />
                </label>
              )}
            </div>
          );
        })}
        <ErrorLine>{task.error}</ErrorLine>
        <button
          disabled={task.pending}
          className="primary"
          onClick={() =>
            void task.run(async () => {
              const { version: next, ...result } = await manage<InviteText & { version: number }>(
                "organizations/local/calendar-invites",
                config,
                "PATCH",
                version,
              );
              newVersion(next);
              change(result);
              mark(true);
              refresh();
            })
          }
        >
          {saved ? "Saved" : "Save default descriptions"}
        </button>
      </div>
    </details>
  );
}
