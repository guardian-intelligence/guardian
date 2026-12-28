import { LinkCodeButton } from "./LinkCode";
import { ProfilePhoto, type PhotoChange } from "./ProfilePhoto";
import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { DateOverrides, WeeklyHours } from "./ScheduleHours";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { OutOfOffice } from "./OutOfOffice";
import { TravelSchedule } from "./TravelSchedule";
import { appearance } from "./appearance";
import { AppearanceSettings, usableColors } from "./BookingAppearance";
import { DefaultInvites } from "./DefaultInvites";
import { WorkspaceInvites } from "./CalendarSettings";
import { manage, useTask } from "./client";
import {
  type AvailabilityView,
  type PreferencesView,
  type Schedule,
  type Profile,
  prefix,
  weeklyHours,
} from "./model";
import { instants, iso, rangeLabel, today, weekdays } from "./time";
import { ErrorLine, Segments, Title, Toggle, Zone } from "./ui";
import { LimitFields } from "./Editor";

type Props = { data: AvailabilityView; refresh: () => void };
function ScheduleEditor({
  data,
  schedule,
  refresh,
  select,
}: Props & { schedule: Schedule | undefined; select: (id: string) => void }) {
  const [name, setName] = useState(schedule?.name ?? "");
  const [zone, setZone] = useState(schedule?.timeZone ?? data.profile.timeZone);
  const [revision, setRevision] = useState(schedule?.version ?? 1);
  const [normal, makeDefault] = useState(!!schedule?.isDefault);
  const [hoursByDay, update] = useState(() =>
    weekdays.map((day) =>
      (schedule?.availability ?? weeklyHours())
        .filter((w) => w.days.includes(day))
        .map(({ startTime, endTime }) => ({ startTime, endTime })),
    ),
  );
  const [overrides, edit] = useState(schedule?.overrides ?? []);
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const task = useTask();
  function save() {
    void task.run(async () => {
      const result = await manage<Schedule>(
        schedule ? "schedules/" + schedule.id : "schedules",
        {
          name,
          timeZone: zone,
          isDefault: normal,
          overrides,
          availability: hoursByDay.flatMap((rows, i) =>
            rows.map((w) => ({ ...w, days: [weekdays[i]] })),
          ),
        },
        schedule ? "PATCH" : "POST",
        schedule ? revision : undefined,
      );
      refresh();
      setRevision(result.version ?? 1);
      select(result.id);
      setSaved(true);
    });
  }
  return (
    <div
      className="av-stack"
      inert={task.pending}
      aria-busy={task.pending}
      onChange={() => setSaved(false)}
    >
      <div className="av-row">
        <label>
          Schedule name
          <input
            value={name}
            placeholder="Working hours"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <Zone
          value={zone}
          choose={(v) => {
            setZone(v);
            setSaved(false);
          }}
        />
      </div>
      {schedule?.isDefault && (
        <small>
          Traveling? <a href={prefix + "/settings#travel"}>Schedule a time zone change</a> for these
          hours.
        </small>
      )}
      {!schedule?.isDefault && (
        <Toggle label="Make default" checked={normal} onChange={makeDefault} />
      )}
      <WeeklyHours
        days={hoursByDay}
        firstDay={data.profile.weekStart}
        update={(next) => {
          update(next);
          setSaved(false);
        }}
      />
      <DateOverrides
        weekStart={data.profile.weekStart}
        zone={zone}
        rows={overrides}
        update={(next) => {
          edit(next);
          setSaved(false);
        }}
      />
      {!hoursByDay.some((r) => r.length) &&
        !overrides.some((r) => r.date >= today(zone) && r.startTime !== r.endTime) && (
          <small>This schedule has no open hours. Add an override to offer specific dates.</small>
        )}
      <ErrorLine>{task.error}</ErrorLine>
      <div className="av-actions end">
        {schedule && !schedule.isDefault && (
          <button
            className="danger"
            onClick={() =>
              deleting
                ? task.run(async () => {
                    await manage("schedules/" + schedule.id, {}, "DELETE", revision);
                    refresh();
                    select("");
                  })
                : setDeleting(true)
            }
          >
            {deleting ? "Confirm deletion" : "Delete schedule"}
          </button>
        )}
        <button className="primary" disabled={task.pending || !name.trim()} onClick={save}>
          {saved ? "Saved" : "Save schedule"}
        </button>
      </div>
    </div>
  );
}
function Blocks({ data, refresh }: Props) {
  const h24 = useOwner24HourTime();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [title, setTitle] = useState("");
  const [scheduleId, setSchedule] = useState("");
  const zone = data.schedules.find((s) => s.id === scheduleId)?.timeZone ?? data.profile.timeZone;
  const task = useTask();
  const path = "busy";
  const type = "datetime-local";
  function stamp(input: string) {
    const times = instants(input.slice(0, 10), input.slice(11, 16), zone);
    if (times.length !== 1)
      throw new Error("Choose an unambiguous local time outside the clock change.");
    return iso(times[0]!);
  }
  return (
    <div className="av-stack">
      <form
        className="av-surface av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(async () => {
            const block = { start: stamp(start), end: stamp(end), title: title || "Busy" };
            await manage(path, { ...block, scheduleId: scheduleId || null });
            setTitle("");
            setStart("");
            setEnd("");
            refresh();
          });
        }}
      >
        <h2>Block time</h2>
        <label>
          Title
          <input placeholder="Busy" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Applies to
          <select value={scheduleId} onChange={(e) => setSchedule(e.target.value)}>
            <option value="">All schedules</option>
            {data.schedules.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="av-row">
          <label>
            Starts
            <input type={type} required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Ends
            <input
              type={type}
              required
              value={end}
              min={start}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        <small>Times in {zone}</small>
        <button className="primary start" disabled={task.pending}>
          <Plus />
          Block time
        </button>
      </form>
      <ErrorLine>{task.error}</ErrorLine>
      {data.busy.map((b) => (
        <div key={b.id} className="av-surface av-item">
          <div>
            <strong>{b.title}</strong>
            <div className="av-line">
              <CalendarDays />
              {rangeLabel(b.start, b.end, data.profile.timeZone, h24)}
            </div>
            <small>
              {data.schedules.find((s) => s.id === b.scheduleId)?.name ?? "All schedules"}
            </small>
          </div>
          <button
            className="av-icon"
            aria-label="Remove block"
            onClick={() =>
              task.run(async () => {
                await manage(path + "/" + b.id, {}, "DELETE");
                refresh();
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </div>
  );
}
export function Availability({ data, refresh }: Props) {
  const [view, set] = useState("hours");
  const [id, select] = useState("");
  const current =
    id === "new"
      ? undefined
      : (data.schedules.find((s) => s.id === id) ?? data.schedules.find((s) => s.isDefault));
  return (
    <div className="av-narrow">
      <Title
        heading="Availability"
        sub="Set working hours, override specific dates, and protect time off."
      >
        <a className="av-btn" href={prefix + "/apps"}>
          <CalendarDays />
          Calendars
        </a>
        <Segments
          value={view}
          choose={set}
          label="Availability"
          values={[
            ["hours", "Schedules"],
            ["away", "Out of office"],
            ["busy", "Blocked time"],
          ]}
        />
      </Title>
      {view === "hours" ? (
        <div className="av-stack">
          <div className="av-row">
            <select
              aria-label="Select schedule"
              value={current?.id ?? "new"}
              onChange={(e) => select(e.target.value)}
            >
              {data.schedules.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                  {s.isDefault ? " (default)" : ""}
                </option>
              ))}
              {!current && <option value="new">New schedule</option>}
            </select>
            <button onClick={() => select("new")}>
              <Plus />
              New schedule
            </button>
          </div>
          <ScheduleEditor
            key={current?.id ?? "new"}
            data={data}
            schedule={current}
            refresh={refresh}
            select={select}
          />
        </div>
      ) : view === "away" ? (
        <OutOfOffice data={data} refresh={refresh} />
      ) : (
        <Blocks data={data} refresh={refresh} />
      )}
    </div>
  );
}
export function ProfileSettings({ data, refresh }: { data: PreferencesView; refresh: () => void }) {
  const [changes, set] = useState<Partial<Profile>>({});
  const [photo, stagePhoto] = useState<PhotoChange>();
  const [defaultId, selectDefault] = useState<string>();
  const p = { ...data.profile, ...changes };
  // A dashboard-only change must not overwrite a newer guest setting on another device.
  const guestStyle = changes.bookingAppearance ?? appearance(data.profile);
  const defaultSchedule = data.schedules.find((s) => s.isDefault);
  const [saved, mark] = useState(false);
  const task = useTask();
  function update(patch: Partial<Profile>) {
    set((old) => ({ ...old, ...patch }));
    mark(false);
  }
  return (
    <div className="av-narrow">
      <Title heading="Settings" sub="Customize your public profile and booking defaults.">
        <a className="av-btn" href={prefix + "/setup"}>
          Calendar setup
        </a>
        <a className="av-btn" href={prefix + "/workflows"}>
          Workflows
        </a>
      </Title>
      <div className="av-surface av-fields">
        <ProfilePhoto
          name={p.name}
          url={data.profile.avatarUrl}
          draft={photo}
          saving={task.pending}
          change={(value) => {
            stagePhoto(value);
            mark(false);
          }}
        />
        <label>
          Display name
          <input maxLength={80} value={p.name} onChange={(e) => update({ name: e.target.value })} />
        </label>
        <label>
          Public page
          <div className="av-prefix">
            <small>anveio.com/calendar/p/</small>
            <input value={p.username} onChange={(e) => update({ username: e.target.value })} />
          </div>
        </label>
        {p.username === data.profile.username && (
          <LinkCodeButton target={{ profile: data.profile.username }} />
        )}
        {p.username !== data.profile.username && (
          <ErrorLine>Changing your username will change existing public booking URLs.</ErrorLine>
        )}
        <label>
          Bio
          <textarea
            maxLength={2000}
            value={p.bio}
            onChange={(e) => update({ bio: e.target.value })}
          />
        </label>
        <Zone value={p.timeZone} choose={(timeZone) => update({ timeZone })} />
        <label>
          Default schedule
          <select
            value={defaultId ?? defaultSchedule?.id}
            onChange={(ev) => {
              selectDefault(ev.target.value);
              mark(false);
            }}
          >
            {data.schedules.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name} · {s.timeZone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <small>Used by booking links without a specific schedule.</small>
        <TravelSchedule scheduleId={defaultId ?? defaultSchedule?.id} />
        <div className="av-row">
          <label>
            Start of week
            <select
              value={p.weekStart}
              onChange={(ev) => update({ weekStart: ev.target.value as Profile["weekStart"] })}
            >
              {weekdays.map((day) => (
                <option key={day}>{day}</option>
              ))}
            </select>
          </label>
          <label>
            Time format
            <select
              value={p.timeFormat ?? 12}
              onChange={(ev) => update({ timeFormat: ev.target.value === "24" ? 24 : 12 })}
            >
              <option value="12">12-hour (2:30pm)</option>
              <option value="24">24-hour (14:30)</option>
            </select>
          </label>
        </div>
        <small>
          The first day sets your calendar layout, weekly filters and limits. Guests choose their
          own time format.
        </small>
        <AppearanceSettings
          dashboard={p.theme}
          settings={guestStyle}
          change={(bookingAppearance) => update({ bookingAppearance })}
          dashboardChange={(theme) => update({ theme })}
        />
        <DefaultInvites />
        <WorkspaceInvites data={data} refresh={refresh} />
        <h2 className="av-subheading">Booking limits across links</h2>
        <LimitFields
          value={p.bookingLimitsCount}
          change={(bookingLimitsCount) => update({ bookingLimitsCount })}
        />
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button
            className="primary"
            disabled={task.pending || !usableColors(guestStyle)}
            onClick={() =>
              task.run(async () => {
                await manage("me", { ...changes, ...photo, defaultScheduleId: defaultId }, "PATCH");
                stagePhoto((current) => (current === photo ? undefined : current));
                // A save only covers the values sent when it started.
                set((current) => (current === changes ? {} : current));
                selectDefault((current) => (current === defaultId ? undefined : current));
                refresh();
                mark(true);
              })
            }
          >
            {saved && !photo && defaultId === undefined && !Object.keys(changes).length
              ? "Saved"
              : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
