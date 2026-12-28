import { type LinkContext, type EventType, prefix } from "./model";
import type { InitialLink } from "./NewLink";
import { Toggle } from "./ui";

export function LinkHosts({
  e,
  data,
  existing,
  update,
}: {
  e: InitialLink;
  data: LinkContext;
  existing: EventType | undefined;
  update: (patch: Partial<InitialLink>) => void;
}) {
  const team = data.teams.find((t) => t.id === e.teamId);
  const pool = data.bookingPools.find((p) => existing && p.eventTypeIds.includes(existing.id));
  const rr = e.mode === "roundRobin";
  const members = team ? data.hosts.filter((h) => team.hostIds.includes(h.id)) : data.hosts;
  const fixed = e.fixedHostIds ?? [],
    settings = e.hostSettings ?? [];
  const assigned = e.assignAllTeamMembers;
  function roster(ids: string[], mandatory: string[], all: boolean) {
    const next = all && team ? team.hostIds.filter((id) => !mandatory.includes(id)) : ids;
    update({
      hostIds: next,
      fixedHostIds: mandatory,
      assignAllTeamMembers: all,
      hostSettings: settings.filter(
        (x) => mandatory.includes(x.id) || (!all && next.includes(x.id)),
      ),
    });
  }
  return (
    <>
      <label>
        Meeting type
        <select
          disabled={!!pool}
          value={e.mode}
          onChange={(ev) => {
            const mode = ev.target.value as EventType["mode"];
            const group = mode === "personal" ? undefined : team;
            update({
              mode,
              teamId: group?.id ?? null,
              hostIds: group?.hostIds ?? [],
              fixedHostIds: [],
              hostSettings: [],
              assignAllTeamMembers: !!group,
              scheduleId: null,
            });
          }}
        >
          {!existing?.teamId && <option value="personal">For myself</option>}
          <option value="roundRobin">Round robin</option>
          <option value="collective">Collective</option>
        </select>
      </label>
      {e.mode !== "personal" && (
        <>
          {!!data.teams.length && (
            <label>
              Scheduling team
              <select
                disabled={!!existing?.teamId}
                value={e.teamId ?? ""}
                onChange={(ev) => {
                  const next = data.teams.find((t) => t.id === ev.target.value);
                  update({
                    teamId: next?.id ?? null,
                    hostIds: next?.hostIds ?? [],
                    fixedHostIds: [],
                    hostSettings: [],
                    assignAllTeamMembers: !!next,
                  });
                }}
              >
                <option value="">My profile</option>
                {data.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p>
            {rr
              ? "One rotating host joins each meeting. Fixed hosts must also be free."
              : "Everyone selected must be available."}{" "}
            {!team && "Choose at least two hosts. "}
            <a href={prefix + "/teams"}>Manage hosts</a>
          </p>
          {pool && (
            <small>
              Booking limits apply from {pool.name}. Remove this link from its pool before changing
              the meeting type.
            </small>
          )}
          {team && (
            <Toggle
              label="Assign all team members"
              checked={!!assigned}
              onChange={(on) => roster(e.hostIds, fixed, on)}
            />
          )}
          {team && assigned && <small>New team members will be added automatically.</small>}
          {rr && (
            <Toggle
              label="Use assignment weights"
              checked={e.isRRWeightsEnabled !== false}
              onChange={(val) => update({ isRRWeightsEnabled: val })}
            />
          )}
          {members.map((h) => {
            const role = fixed.includes(h.id)
              ? "fixed"
              : e.hostIds.includes(h.id)
                ? "active"
                : "off";
            const rule = settings.find((x) => x.id === h.id) ?? { id: h.id };
            const patch = (change: Partial<typeof rule>) =>
              update({
                hostSettings: [...settings.filter((x) => x.id !== h.id), { ...rule, ...change }],
              });
            return (
              <div className="av-participant-rule" key={h.id}>
                <strong>{h.name}</strong>
                <select
                  aria-label={"Role for " + h.name}
                  value={role}
                  disabled={assigned && !rr}
                  onChange={(ev) => {
                    const ids = e.hostIds.filter((x) => x !== h.id),
                      mandatory = fixed.filter((x) => x !== h.id);
                    if (ev.target.value === "fixed") mandatory.push(h.id);
                    if (ev.target.value === "active") ids.push(h.id);
                    roster(ids, mandatory, !!assigned);
                  }}
                >
                  {!assigned && <option value="off">Off</option>}
                  <option value="active">{rr ? "Rotating" : "Attending"}</option>
                  {rr && <option value="fixed">Fixed</option>}
                </select>
                {role !== "off" && (!assigned || role === "fixed") && (
                  <details>
                    <summary>Host settings</summary>
                    <div className="av-stack">
                      <label>
                        Schedule
                        <select
                          value={rule.scheduleId ?? ""}
                          onChange={(ev) => patch({ scheduleId: ev.target.value || null })}
                        >
                          <option value="">Host default</option>
                          {data.schedules.map((s) => (
                            <option value={s.id} key={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {rr && role === "active" && (
                        <div className="av-row">
                          <label>
                            Priority
                            <select
                              value={rule.priority ?? ""}
                              onChange={(ev) =>
                                patch({
                                  priority: ev.target.value === "" ? undefined : +ev.target.value,
                                })
                              }
                            >
                              <option value="">Host default</option>
                              {["Lowest", "Low", "Medium", "High", "Highest"].map((p, i) => (
                                <option key={p} value={i}>
                                  {p}
                                </option>
                              ))}
                            </select>
                          </label>
                          {e.isRRWeightsEnabled !== false && (
                            <label>
                              Weight
                              <input
                                type="number"
                                min={1}
                                max={10000}
                                value={rule.weight ?? ""}
                                placeholder={String(h.weight)}
                                onChange={(ev) => patch({ weight: +ev.target.value || undefined })}
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
        </>
      )}
    </>
  );
}
