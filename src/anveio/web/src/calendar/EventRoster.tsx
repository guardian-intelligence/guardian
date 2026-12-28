import { useState } from "react";
import { ArrowUp, ArrowDown, Trash2, Users } from "lucide-react";
import type { Dashboard } from "./model";
import type { Gathering } from "./eventModel";
import { manage, useTask } from "./client";
import { ErrorLine, Modal } from "./ui";

export function EventHosts({
  event: e,
  data,
  refresh,
}: {
  event: Gathering;
  data: Dashboard;
  refresh: () => void;
}) {
  const [drafting, open] = useState(false);
  const [address, change] = useState("");
  const task = useTask();
  const team = data.teams.find((t) => t.id === e.teamId);
  const rows = e.coHosts ?? [];
  // A successful write resolves before the updated event list arrives. Keep
  // actions disabled until the server version for the next write is available.
  const [waiting, waitForRefresh] = useState<number>();
  const pending = task.pending || waiting === e.version;
  const names = [
    data.profile.name,
    ...(e.hosts ?? []).flatMap((x) => {
      const h = data.hosts.find((h) => h.id === x.userId);
      return h ? [h.name] : [];
    }),
  ];
  const changeDraft = (suffix: string, method: "PATCH" | "POST" | "DELETE", body: unknown = {}) =>
    task.run(async () => {
      await manage("events/" + e.id + "/co-hosts" + suffix, body, method, e.version);
      waitForRefresh(e.version);
      if (method === "POST") change("");
      refresh();
    });
  const move = (index: number, delta: number) => {
    const ids = rows.map((x) => x.id);
    ids.splice(index + delta, 0, ids.splice(index, 1)[0]!);
    void changeDraft("/order", "PATCH", { coHostIds: ids });
  };
  return (
    <div className="av-row av-wrap">
      <span className="av-line">
        <Users />
        {team?.name && <strong>{team.name}</strong>}
        {names.join(", ")}
      </span>
      {e.state !== "cancelled" && (
        <button
          onClick={() => {
            open(true);
            task.setError("");
          }}
        >
          Co-host drafts{rows.length > 0 ? " · " + rows.length : ""}
        </button>
      )}
      {drafting && (
        <Modal title="Co-host drafts" close={() => open(false)}>
          <div className="av-stack">
            <p>
              Keep a private list for {e.title}. These drafts do not send invitations, grant access
              or reserve time.
            </p>
            <form
              className="av-stack"
              onSubmit={(ev) => {
                ev.preventDefault();
                void changeDraft("", "POST", { email: address });
              }}
            >
              <label>
                Co-host email
                <input
                  type="email"
                  required
                  autoComplete="off"
                  value={address}
                  maxLength={254}
                  onChange={(ev) => change(ev.target.value)}
                  placeholder="name@example.test"
                />
              </label>
              <button className="primary" disabled={pending || !address.trim()}>
                Add draft
              </button>
            </form>
            <ErrorLine>{task.error}</ErrorLine>
            {rows.map((row, i) => (
              <div key={row.id} className="av-row av-wrap">
                <span>{row.email}</span>
                <div className="av-actions">
                  <button
                    aria-label={"Move " + row.email + " up"}
                    disabled={pending || i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    aria-label={"Move " + row.email + " down"}
                    disabled={pending || i === rows.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    aria-label={"Remove " + row.email}
                    disabled={pending}
                    onClick={() => void changeDraft("/" + row.id, "DELETE")}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
            <div className="av-actions end">
              <button disabled={pending} onClick={() => open(false)}>
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
