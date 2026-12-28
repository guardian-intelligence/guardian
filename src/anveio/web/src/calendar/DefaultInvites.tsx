import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import * as v from "valibot";
import { api, useData, useTask } from "./client";
import { inviteDefaultsSchema, type InviteDefaults, type InvitePreferences } from "./model";
import { ErrorLine, TimeFormat, Toggle } from "./ui";
import { MeetingSpacing, validSpacing } from "./InvitePreview";

const path = "me/invite-defaults";
export function DefaultInvites() {
  const [active, open] = useState(false);
  const { data, error, refresh } = useData<InvitePreferences>(active ? path : "", true);
  return (
    <details
      className="av-subgroup"
      onToggle={(e) => {
        if (e.currentTarget.open) open(true);
      }}
    >
      <summary>One-off invite defaults</summary>
      {error ? (
        <div className="av-stack">
          <ErrorLine>{error}</ErrorLine>
          <button onClick={refresh}>Try again</button>
        </div>
      ) : data ? (
        <DefaultsEditor data={data} />
      ) : (
        <p role="status">Loading defaults…</p>
      )}
    </details>
  );
}

function DefaultsEditor({ data }: { data: InvitePreferences }) {
  const [saved, commit] = useState(data);
  const h24 = useOwner24HourTime();
  const [value, change] = useState(data.settings ?? v.parse(inviteDefaultsSchema, { h24 }));
  const [notice, mark] = useState("");
  const task = useTask();
  function patch(fields: Partial<InviteDefaults>) {
    change({ ...value, ...fields });
    mark("");
    task.setError("");
  }
  const invalid = !value.title.trim()
    ? "Enter a default meeting title."
    : !Number.isInteger(value.lengthInMinutes) ||
        value.lengthInMinutes < 1 ||
        value.lengthInMinutes > 1440
      ? "Use a whole duration of 1 to 1,440 minutes."
      : !validSpacing(value)
        ? "Enter whole minutes for notice and buffers."
        : "";
  function save(reset: boolean) {
    void task.run(async () => {
      mark("");
      const next = await api<InvitePreferences>(path, {
        owner: true,
        version: saved.version,
        ...(reset ? { method: "DELETE" as const } : { method: "PUT" as const, body: value }),
      });
      commit(next);
      change(next.settings ?? v.parse(inviteDefaultsSchema, { h24 }));
      mark(reset ? "Standard settings restored." : "Saved for new one-off invites.");
    });
  }
  return (
    <div className="av-stack">
      <p>
        These settings apply when you start a new one-off invite. Existing links and templates keep
        their own settings.
      </p>
      <fieldset className="av-stack av-defaults" disabled={task.pending}>
        <label>
          Default meeting title
          <input
            value={value.title}
            maxLength={120}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </label>
        <label>
          Default duration in minutes
          <input
            type="number"
            min={1}
            max={1440}
            value={value.lengthInMinutes || ""}
            onChange={(e) => patch({ lengthInMinutes: +e.target.value })}
          />
        </label>
        <label>
          Default location
          <input
            value={value.location}
            maxLength={250}
            placeholder="Optional address or meeting URL"
            onChange={(e) => patch({ location: e.target.value })}
          />
        </label>
        <small>
          A saved location starts hidden until the meeting is confirmed. You can change it on an
          individual invite.
        </small>
        <div className="av-row">
          <strong>Time format</strong>
          <TimeFormat h24={value.h24} set={(h24) => patch({ h24 })} />
        </div>
        <Toggle
          label="Hold proposed times"
          checked={value.holdOptions}
          onChange={(holdOptions) => patch({ holdOptions })}
        />
        <Toggle
          label="Require my approval"
          checked={value.requireApproval}
          onChange={(requireApproval) => patch({ requireApproval })}
        />
        <Toggle
          label="Allow extra guests"
          checked={value.allowGuests}
          onChange={(allowGuests) => patch({ allowGuests })}
        />
        <MeetingSpacing
          value={{
            beforeEventBuffer: value.beforeEventBuffer,
            afterEventBuffer: value.afterEventBuffer,
            minimumBookingNotice: value.minimumBookingNotice,
          }}
          change={patch}
        />
        <ErrorLine>{task.error || invalid}</ErrorLine>
        {notice && <small role="status">{notice}</small>}
        <div className="av-actions end">
          {saved.settings && (
            <button type="button" onClick={() => save(true)}>
              Restore standard defaults
            </button>
          )}
          <button
            type="button"
            className="primary"
            disabled={!!invalid}
            onClick={() => save(false)}
          >
            {task.pending ? "Saving…" : "Save invite defaults"}
          </button>
        </div>
      </fieldset>
    </div>
  );
}
