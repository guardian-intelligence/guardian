import { useOwner24HourTime } from "./ownerClock";
import { useState, type ReactNode } from "react";
import { manage, useTask } from "./client";
import { type Dashboard, type Host, profilePath, slugify, unlimited } from "./model";
import {
  type Team,
  type Pool,
  type HostAbsence,
  intervals,
  capNames,
  toCounts,
  effectiveCap,
} from "./teamModel";
import { clock, instants, iso, wall, weekdays } from "./time";
import { ErrorLine, Modal, Zone } from "./ui";
import { LimitFields } from "./Editor";

export type Common = { data: Dashboard; close: () => void; done: () => void };
function Sheet({
  title,
  save,
  close,
  children,
  disabled = false,
}: {
  title: string;
  save: () => Promise<void>;
  close: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const task = useTask();
  return (
    <Modal title={title} close={close}>
      <form
        className="av-stack"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(save);
        }}
      >
        {children}
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={disabled || task.pending}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function HostEditor({ data, close, done, host }: Common & { host: Host | undefined }) {
  const [name, rename] = useState(host?.name ?? "");
  const [scheduleId, set] = useState(
    host?.scheduleId ?? data.schedules.find((x) => x.isDefault)!.id,
  );
  const [weight, setWeight] = useState(host?.weight ?? 1),
    [priority, setPriority] = useState(host?.priority ?? 0);
  const [limits, limit] = useState(host?.bookingLimitsCount ?? unlimited());
  return (
    <Sheet
      title={host ? "Edit host" : "Add host"}
      close={close}
      save={async () => {
        await manage(
          host ? "hosts/" + host.id : "hosts",
          { name, scheduleId, weight, priority, bookingLimitsCount: limits },
          host ? "PATCH" : "POST",
        );
        done();
      }}
    >
      <p>
        A local host uses an availability schedule. Saving one sends no invitation and grants no
        access.
      </p>
      <label>
        Host name
        <input required maxLength={80} value={name} onChange={(e) => rename(e.target.value)} />
      </label>
      <label>
        Schedule
        <select value={scheduleId} onChange={(e) => set(e.target.value)}>
          {data.schedules.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.timeZone}
            </option>
          ))}
        </select>
      </label>
      <div className="av-row">
        <label>
          Priority
          <input
            type="number"
            min={0}
            max={10}
            value={priority}
            onChange={(e) => setPriority(+e.target.value)}
          />
        </label>
        <label>
          Weight
          <input
            type="number"
            min={1}
            max={100}
            value={weight}
            onChange={(e) => setWeight(+e.target.value)}
          />
        </label>
      </div>
      <small>
        Higher priority goes first. At equal priority, hosts with a higher weight receive more
        bookings.
      </small>
      <strong>Booking limits across all links</strong>
      <LimitFields value={limits} change={limit} />
    </Sheet>
  );
}
function CheckList({
  records,
  selected,
  change,
}: {
  records: { name: string; id: string }[];
  selected: string[];
  change: (ids: string[]) => void;
}) {
  return (
    <div className="av-team-checks av-surface">
      {records.map((r) => (
        <label key={r.id} className="av-check">
          <input
            type="checkbox"
            checked={selected.includes(r.id)}
            onChange={(e) =>
              change(e.target.checked ? [...selected, r.id] : selected.filter((id) => id !== r.id))
            }
          />
          {r.name}
        </label>
      ))}
    </div>
  );
}
export function TeamEditor({ data, close, done, team }: Common & { team: Team | undefined }) {
  const [name, rename] = useState(team?.name ?? ""),
    [slug, path] = useState(team?.slug ?? "");
  const [manual, lock] = useState(!!team);
  const [bio, about] = useState(team?.bio ?? "");
  const [ids, select] = useState(team?.hostIds ?? []);
  const [zone, setZone] = useState(team?.timeZone ?? data.profile.timeZone);
  const [weekStart, first] = useState(team?.weekStart ?? data.profile.weekStart);
  const [theme, appearance] = useState(team?.theme ?? data.profile.theme);
  const [limits, limit] = useState(team?.bookingLimits ?? unlimited());
  return (
    <Sheet
      title={team ? "Edit team" : "New team"}
      close={close}
      save={async () => {
        await manage(
          team ? "teams/" + team.id : "organizations/local/teams",
          {
            name,
            slug,
            bio,
            timeZone: zone,
            weekStart,
            theme,
            hostIds: ids,
            bookingLimits: limits,
          },
          team ? "PATCH" : "POST",
          team?.version,
        );
        done();
      }}
    >
      <label>
        Team name
        <input
          required
          maxLength={155}
          value={name}
          onChange={(e) => {
            rename(e.target.value);
            if (!manual) path(slugify(e.target.value));
          }}
        />
      </label>
      <label>
        Team URL
        <div className="av-prefix">
          <small>anveio.com{profilePath("")}</small>
          <input
            aria-label="Team URL"
            required
            maxLength={70}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value={slug}
            onChange={(e) => {
              lock(true);
              path(e.target.value);
            }}
          />
        </div>
      </label>
      {team && slug !== team.slug && (
        <p>Changing the URL will retire the old team and meeting addresses.</p>
      )}
      <label>
        Public description
        <textarea maxLength={2000} rows={2} value={bio} onChange={(e) => about(e.target.value)} />
      </label>
      <strong>Scheduling hosts</strong>
      {data.hosts.length ? (
        <CheckList records={data.hosts} selected={ids} change={select} />
      ) : (
        <p>You can add local hosts after saving this team.</p>
      )}
      <Zone value={zone} choose={setZone} />
      <div className="av-row">
        <label>
          Week starts
          <select value={weekStart} onChange={(e) => first(e.target.value as typeof weekStart)}>
            {weekdays.map((day) => (
              <option key={day}>{day}</option>
            ))}
          </select>
        </label>
        <label>
          Theme
          <select value={theme} onChange={(e) => appearance(e.target.value as typeof theme)}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </div>
      <strong>Team booking limits</strong>
      <LimitFields value={limits} change={limit} />
    </Sheet>
  );
}
function TeamSelect({
  teams,
  value,
  change,
  locked,
}: {
  teams: Team[];
  value: string;
  change: (id: string) => void;
  locked: boolean;
}) {
  return (
    <label>
      Team
      <select required disabled={locked} value={value} onChange={(e) => change(e.target.value)}>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function PoolEditor({ data, close, done, pool }: Common & { pool: Pool | undefined }) {
  const [teamId, choose] = useState(pool?.teamId ?? data.teams[0]!.id);
  const [name, rename] = useState(pool?.name ?? "");
  const [mode, setMode] = useState(pool?.mode ?? "SHARED");
  const [ids, select] = useState(pool?.eventTypeIds ?? []);
  const [limits, limit] = useState(toCounts(pool ?? {}));
  const unavailable = new Set(
    data.bookingPools.filter((p) => p.id !== pool?.id).flatMap((p) => p.eventTypeIds),
  );
  const records = data.events
    .filter((e) => e.teamId === teamId && e.mode === "roundRobin" && !unavailable.has(e.id))
    .map((e) => ({ id: e.id, name: e.title }));
  return (
    <Sheet
      title={pool ? "Edit pool" : "New pool"}
      close={close}
      disabled={!ids.length || !Object.values(limits).some(Boolean)}
      save={async () => {
        const values = Object.fromEntries(intervals.map((k) => [k, limits[capNames[k]] || null]));
        await manage(
          "teams/" + teamId + "/booking-limit-pools" + (pool ? "/" + pool.id : ""),
          { name, mode, eventTypeIds: ids, ...values },
          pool ? "PATCH" : "POST",
          pool?.version,
        );
        done();
      }}
    >
      <TeamSelect
        teams={data.teams}
        value={teamId}
        change={(id) => {
          choose(id);
          select([]);
        }}
        locked={!!pool}
      />
      <label>
        Pool name
        <input required maxLength={120} value={name} onChange={(e) => rename(e.target.value)} />
      </label>
      <label>
        Apply limits
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="SHARED">Across selected links</option>
          <option value="PER_EVENT">Separately for each link</option>
        </select>
      </label>
      <strong>Round-robin links</strong>
      {records.length ? (
        <CheckList records={records} selected={ids} change={select} />
      ) : (
        <p>This team has no round-robin links outside another pool. Create one in Links.</p>
      )}
      <strong>Limits for each rotating host</strong>
      <LimitFields value={limits} change={limit} />
      <small>Set at least one. Fixed hosts are excluded. Personal limits still apply.</small>
    </Sheet>
  );
}
export function PersonalCap({ pool, host, close, done }: Common & { pool: Pool; host: Host }) {
  const [limits, limit] = useState(toCounts(pool.hostLimits[host.id] ?? {}));
  const proposed = {
    ...pool,
    hostLimits: {
      ...pool.hostLimits,
      [host.id]: Object.fromEntries(intervals.map((k) => [k, limits[capNames[k]] || null])),
    },
  };
  const effective = effectiveCap(proposed, host.id, host.bookingLimitsCount);
  return (
    <Sheet
      title={"Limits for " + host.name}
      close={close}
      save={async () => {
        await manage(
          "teams/" + pool.teamId + "/booking-limit-pools/" + pool.id + "/hosts/" + host.id,
          { hostLimit: proposed.hostLimits[host.id] },
          "PUT",
          pool.version,
        );
        done();
      }}
    >
      <p>Leave a field empty to inherit the pool limit. The host’s overall limits still apply.</p>
      {intervals
        .filter((k) => pool[k])
        .map((k) => {
          const key = capNames[k];
          return (
            <label key={k}>
              Per {key}
              <input
                type="number"
                min={1}
                max={host.bookingLimitsCount?.[key] || 100000}
                placeholder={String(pool[k])}
                value={limits[key] || ""}
                onChange={(e) => limit({ ...limits, [key]: +e.target.value })}
              />
              <small>
                Pool {pool[k]} · Effective limit {effective[k]}
              </small>
            </label>
          );
        })}
      <div className="av-actions">
        <button type="button" onClick={() => limit(unlimited())}>
          Use pool limits
        </button>
      </div>
    </Sheet>
  );
}

function localTime(instant: string | undefined, zone: string) {
  if (!instant) return "";
  const { date, time } = wall(instant, zone);
  return date + "T" + time;
}
function choices(value: string, zone: string) {
  const [date, time] = value.split("T");
  return date && time ? instants(date, time, zone) : [];
}
function Boundary({
  label,
  value,
  change,
  zone,
  selected,
  set,
}: {
  label: string;
  value: string;
  change: (x: string) => void;
  zone: string;
  selected: string;
  set: (x: string) => void;
}) {
  const h24 = useOwner24HourTime();
  const times = choices(value, zone);
  return (
    <label>
      {label}
      <input
        aria-label={label}
        type="datetime-local"
        required
        value={value}
        onChange={(e) => {
          change(e.target.value);
          set("");
        }}
      />
      {value && !times.length && <small>The clock skips this time. Choose another.</small>}
      {times.length > 1 && (
        <select
          required
          aria-label={label + " occurrence"}
          value={selected}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">Choose an occurrence</option>
          {times.map((t) => (
            <option key={t} value={iso(t)}>
              {clock(t, zone, h24, true)}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}
export function AbsenceEditor({
  data,
  close,
  done,
  away,
}: Common & { away: HostAbsence | undefined }) {
  const [teamId, choose] = useState(away?.teamId ?? data.teams[0]!.id);
  const [hostId, assign] = useState(away?.hostId ?? "");
  const hosts = data.hosts.filter((h) =>
    data.teams.find((t) => t.id === teamId)?.hostIds.includes(h.id),
  );
  const member = hosts.find((h) => h.id === hostId);
  const zone =
    data.schedules.find((s) => s.id === member?.scheduleId)?.timeZone ?? data.profile.timeZone;
  const [startTime, startAt] = useState(() => localTime(away?.start, zone)),
    [endTime, endAt] = useState(() => localTime(away?.end, zone));
  const [start, selectStart] = useState(away?.start ?? ""),
    [end, selectEnd] = useState(away?.end ?? "");
  const [reason, why] = useState(away?.reason ?? "vacation"),
    [notes, note] = useState(away?.notes ?? "");
  const boundary = (text: string, selected: string) => {
    const values = choices(text, zone).map(iso);
    return values.length === 1 ? values[0] : values.find((x) => x === selected);
  };
  return (
    <Sheet
      title={away ? "Edit time off" : "Add time off"}
      close={close}
      save={async () => {
        const a = boundary(startTime, start),
          b = boundary(endTime, end);
        if (!a || !b || b <= a) throw Error("Choose a valid start and a later end.");
        await manage(
          "teams/" + teamId + "/users/" + hostId + "/ooo" + (away ? "/" + away.id : ""),
          { start: a, end: b, reason, notes },
          away ? "PATCH" : "POST",
          away?.version,
        );
        done();
      }}
    >
      <TeamSelect
        teams={data.teams}
        locked={!!away}
        value={teamId}
        change={(id) => {
          choose(id);
          assign("");
        }}
      />
      <label>
        Host
        <select
          required
          disabled={!!away}
          value={hostId}
          onChange={(e) => {
            assign(e.target.value);
            selectStart("");
            selectEnd("");
          }}
        >
          <option value="">Choose a host</option>
          {hosts.map((h) => (
            <option value={h.id} key={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      </label>
      {member && (
        <>
          <p>
            Blocks {member.name} across all links in {zone.replaceAll("_", " ")}.
          </p>
          <Boundary
            label="From"
            value={startTime}
            change={startAt}
            zone={zone}
            selected={start}
            set={selectStart}
          />
          <Boundary
            label="Until"
            value={endTime}
            change={endAt}
            zone={zone}
            selected={end}
            set={selectEnd}
          />
          <label>
            Reason
            <select value={reason} onChange={(e) => why(e.target.value as typeof reason)}>
              {["vacation", "travel", "sick", "public_holiday", "unspecified"].map((r) => (
                <option key={r} value={r}>
                  {r.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Private notes
            <textarea
              maxLength={2000}
              rows={2}
              value={notes}
              onChange={(e) => note(e.target.value)}
            />
          </label>
        </>
      )}
    </Sheet>
  );
}
