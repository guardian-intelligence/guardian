import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { Layers3, Users, Plus, Pencil, UserRound, CalendarOff, Trash2, Link2 } from "lucide-react";
import { type Dashboard, prefix, profilePath, type Limits } from "./model";
import { absolute, manage, useTask } from "./client";
import { Title, Modal, Segments, OpenLink, CopyButton, ErrorLine, Avatar } from "./ui";
import { HostEditor, TeamEditor, PoolEditor, PersonalCap, AbsenceEditor } from "./TeamEditors";
import { toCounts, effectiveCap, type Pool } from "./teamModel";
import { rangeLabel } from "./time";

const tabs = [
  ["teams", "Teams"],
  ["hosts", "Hosts"],
  ["pools", "Limits"],
  ["away", "Time off"],
] as const;
type Tab = (typeof tabs)[number][0];
const title = { teams: "New team", hosts: "Add host", pools: "New pool", away: "Add time off" };
const info = {
  teams: "Group local hosts, then create collective or round-robin links for the team.",
  hosts: "Add local scheduling records. This grants no account access and sends no invitations.",
  pools: "Share a booking limit across round-robin links or set it separately for each link.",
  away: "Block time for an individual host, including across teams that share a schedule.",
};
function caps(limits: Limits | undefined) {
  if (!limits) return "";
  return Object.entries(limits)
    .filter(([, value]) => value)
    .map(([unit, value]) => value + " / " + unit)
    .join(" · ");
}
function Actions({ name, edit, remove }: { name: string; edit: () => void; remove: () => void }) {
  return (
    <div className="av-actions">
      <button className="av-icon" aria-label={"Edit " + name} title="Edit" onClick={edit}>
        <Pencil />
      </button>
      <button
        className="av-icon quiet"
        aria-label={"Remove " + name}
        title="Remove"
        onClick={remove}
      >
        <Trash2 />
      </button>
    </div>
  );
}
type Removing = { path: string; title: string; version?: number };
export function Teams({ data, refresh }: { data: Dashboard; refresh: () => void }) {
  const h24 = useOwner24HourTime();
  const [tab, setTab] = useState<Tab>("teams");
  const [id, edit] = useState<string>(),
    [deleting, remove] = useState<Removing>();
  const [personal, adjust] = useState<{ pool: Pool; hostId: string }>();
  const task = useTask();
  const close = () => {
    edit(undefined);
    adjust(undefined);
    remove(undefined);
    task.setError("");
  };
  const done = () => {
    close();
    refresh();
  };
  const common = { data, close, done };
  const noTeam = !data.teams.length && (tab === "pools" || tab === "away");
  const rows = {
    teams: data.teams,
    hosts: data.hosts,
    pools: data.bookingPools,
    away: data.hostAbsences,
  }[tab];
  function choose(next: Tab) {
    setTab(next);
    close();
  }
  const icon = { teams: Users, hosts: UserRound, pools: Layers3, away: CalendarOff };
  const Icon = icon[tab];
  return (
    <div className="av-narrow av-stack">
      <Title heading="Teams" sub="Coordinate availability and limits across your scheduling links.">
        <button className="primary" disabled={noTeam} onClick={() => edit("")}>
          <Plus />
          {title[tab]}
        </button>
      </Title>
      <div className="av-actions">
        <Segments label="Team settings" value={tab} choose={choose} values={tabs} />
      </div>
      <p>{info[tab]}</p>
      {!rows.length && (
        <div className="av-surface av-empty">
          <Icon />
          <h2>
            {
              {
                teams: "Create a scheduling team",
                hosts: "No hosts yet",
                pools: "No booking limit pools",
                away: "No scheduled time off",
              }[tab]
            }
          </h2>
          {noTeam ? (
            <button onClick={() => choose("teams")}>Set up a team</button>
          ) : tab === "teams" && !data.hosts.length ? (
            <>
              <p>Start by adding the hosts whose calendars you want to use.</p>
              <button
                onClick={() => {
                  choose("hosts");
                  edit("");
                }}
              >
                Add host
              </button>
            </>
          ) : (
            <p>Choose “{title[tab]}” to get started.</p>
          )}
        </div>
      )}
      {tab === "teams" &&
        data.teams.map((team) => {
          const hosts = data.hosts.filter((h) => team.hostIds.includes(h.id));
          const links = data.events.filter((e) => e.teamId === team.id && !e.options);
          return (
            <section key={team.id} className="av-surface av-pad av-stack">
              <div className="av-row">
                <div className="av-line">
                  <Avatar name={team.name} />
                  <div>
                    <h2>{team.name}</h2>
                    <small>
                      {hosts.length} {hosts.length === 1 ? "host" : "hosts"} · {links.length}{" "}
                      {links.length === 1 ? "link" : "links"} · {team.timeZone.replaceAll("_", " ")}
                    </small>
                  </div>
                </div>
                <Actions
                  name={team.name}
                  edit={() => edit(team.id)}
                  remove={() =>
                    remove({ path: "teams/" + team.id, title: team.name, version: team.version })
                  }
                />
              </div>
              {team.bio && <p>{team.bio}</p>}
              <div className="av-team-hosts">
                {hosts.map((h) => (
                  <span key={h.id}>{h.name}</span>
                ))}
              </div>
              {caps(team.bookingLimits) && <small>Team limits · {caps(team.bookingLimits)}</small>}
              <div className="av-actions">
                {hosts.length ? (
                  <a className="av-btn" href={prefix + "/links?team=" + team.id}>
                    <Plus />
                    New team link
                  </a>
                ) : (
                  <button onClick={() => edit(team.id)}>Choose hosts</button>
                )}
                <a className="av-btn" href={prefix + "/sequences/" + team.id}>
                  <Layers3 />
                  Sequences
                </a>
                <OpenLink href={profilePath(team.slug)} />
                <CopyButton text={absolute(profilePath(team.slug))} label="Copy team link" />
              </div>
              {!!links.length && (
                <div className="av-rows">
                  {links.map((e) => (
                    <a className="av-item av-line" key={e.id} href={prefix + "/edit/" + e.id}>
                      <Link2 />
                      {e.title}
                      <small>
                        {e.mode === "roundRobin" ? "Round robin" : "Collective"} ·{" "}
                        {e.lengthInMinutes} min{!e.enabled ? " · Paused" : ""}
                      </small>
                    </a>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      {tab === "hosts" &&
        data.hosts.map((h) => (
          <div key={h.id} className="av-item av-surface">
            <div className="av-line">
              <Avatar name={h.name} />
              <div>
                <strong>{h.name}</strong>
                <p>
                  {data.schedules.find((x) => x.id === h.scheduleId)?.name} · Priority {h.priority}{" "}
                  · Weight {h.weight}
                </p>
                {caps(h.bookingLimitsCount) && <small>{caps(h.bookingLimitsCount)}</small>}
              </div>
            </div>
            <Actions
              name={h.name}
              edit={() => edit(h.id)}
              remove={() => remove({ path: "hosts/" + h.id, title: h.name })}
            />
          </div>
        ))}
      {tab === "pools" &&
        data.bookingPools.map((pool) => {
          const links = data.events.filter((e) => pool.eventTypeIds.includes(e.id));
          const reserve = data.hosts.filter((h) => links.some((e) => e.hostIds.includes(h.id)));
          return (
            <section key={pool.id} className="av-surface av-stack av-pad">
              <div className="av-row">
                <div>
                  <h2>{pool.name}</h2>
                  <small>
                    {data.teams.find((t) => t.id === pool.teamId)?.name} ·{" "}
                    {pool.mode === "SHARED" ? "Shared across links" : "Per link"} ·{" "}
                    {caps(toCounts(pool))}
                  </small>
                </div>
                <Actions
                  name={pool.name}
                  edit={() => edit(pool.id)}
                  remove={() =>
                    remove({
                      path: "teams/" + pool.teamId + "/booking-limit-pools/" + pool.id,
                      title: pool.name,
                      version: pool.version,
                    })
                  }
                />
              </div>
              <div className="av-team-hosts">
                {links.map((e) => (
                  <span key={e.id}>{e.title}</span>
                ))}
              </div>
              <div className="av-rows">
                {reserve.map((host) => (
                  <div className="av-item" key={host.id}>
                    <strong>{host.name}</strong>
                    <button onClick={() => adjust({ pool, hostId: host.id })}>
                      <span className="av-visually-hidden">Limits for {host.name}, </span>
                      {caps(toCounts(effectiveCap(pool, host.id, host.bookingLimitsCount)))}
                      <Pencil />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      {tab === "away" &&
        [...data.hostAbsences]
          .sort((a, b) => b.start.localeCompare(a.start))
          .map((row) => {
            const host = data.hosts.find((h) => h.id === row.hostId)!;
            const zone = data.schedules.find((s) => s.id === host.scheduleId)!.timeZone;
            return (
              <div className="av-item av-surface" key={row.id}>
                <div>
                  <strong>{host.name}</strong> · {row.reason.replace("_", " ")}
                  <p>
                    {rangeLabel(row.start, row.end, zone, h24)} · {zone.replaceAll("_", " ")}
                  </p>
                  {row.notes && <small>{row.notes}</small>}
                </div>
                <Actions
                  name={host.name + " time off"}
                  edit={() => edit(row.id)}
                  remove={() =>
                    remove({
                      path: "teams/" + row.teamId + "/users/" + host.id + "/ooo/" + row.id,
                      title: host.name + " time off",
                      version: row.version,
                    })
                  }
                />
              </div>
            );
          })}
      {id !== undefined && tab === "teams" && (
        <TeamEditor {...common} team={data.teams.find((t) => t.id === id)} />
      )}
      {id !== undefined && tab === "hosts" && (
        <HostEditor {...common} host={data.hosts.find((h) => h.id === id)} />
      )}
      {id !== undefined && tab === "pools" && (
        <PoolEditor {...common} pool={data.bookingPools.find((p) => p.id === id)} />
      )}
      {id !== undefined && tab === "away" && (
        <AbsenceEditor {...common} away={data.hostAbsences.find((o) => o.id === id)} />
      )}
      {personal && (
        <PersonalCap
          {...common}
          pool={personal.pool}
          host={data.hosts.find((h) => h.id === personal.hostId)!}
        />
      )}
      {deleting && (
        <Modal title={"Remove " + deleting.title + "?"} close={close}>
          <div className="av-stack">
            <p>Remove this record from Anveio Calendar. Past bookings keep their details.</p>
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-actions end">
              <button onClick={close}>Keep</button>
              <button
                className="danger"
                disabled={task.pending}
                onClick={() =>
                  task.run(async () => {
                    await manage(deleting.path, {}, "DELETE", deleting.version);
                    done();
                  })
                }
              >
                Remove
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
