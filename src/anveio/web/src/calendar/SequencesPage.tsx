import { useState } from "react";
import { ArrowDown, ArrowUp, Layers3, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Dashboard } from "./model";
import { prefix, profilePath, slugify } from "./model";
import type { SequenceDetail } from "./sequenceModel";
import type { Team } from "./teamModel";
import { CopyButton, ErrorLine, Loading, Modal, OpenLink, PageError, Title } from "./ui";
import { manage, useData, useTask } from "./client";

const base = (team: Team) => "organizations/local/teams/" + team.id + "/event-type-sequences";
type Result = { sequences: SequenceDetail[]; nextCursor: string | null };
type Props = { data: Dashboard; team: Team };

function Editor({
  team,
  data,
  current,
  close,
  done,
}: Props & { current: SequenceDetail | undefined; close: () => void; done: () => void }) {
  const [name, rename] = useState(current?.title ?? "");
  const [slug, path] = useState(current?.slug ?? "");
  const [manual, lock] = useState(!!current);
  const [description, describe] = useState(current?.description ?? "");
  const [ids, select] = useState(current?.segments.map((x) => x.eventTypeId) ?? ["", ""]);
  const events = data.events.filter((e) => e.teamId === team.id && !e.options);
  const selected = ids.map((id) => events.find((e) => e.id === id));
  const task = useTask();
  function move(from: number, to: number) {
    const order = ids.slice();
    order.splice(to, 0, order.splice(from, 1)[0]!);
    select(order);
  }
  const length = selected.reduce((total, e) => total + (e?.lengthInMinutes ?? 0), 0);
  const fields = new Set(selected.flatMap((e) => e?.bookingFields.map((q) => q.slug) ?? []));
  return (
    <Modal title={current ? "Edit sequence" : "New sequence"} close={close} wide>
      <form
        className="av-stack"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(async () => {
            await manage(
              base(team) + (current ? "/" + current.uid : ""),
              {
                title: name,
                slug,
                description: description || null,
                segments: ids.map((eventTypeId) => ({ eventTypeId })),
              },
              current ? "PATCH" : "POST",
              current?.version,
            );
            done();
          });
        }}
      >
        <label>
          Sequence title
          <input
            autoFocus
            required
            maxLength={255}
            value={name}
            onChange={(e) => {
              rename(e.target.value);
              if (!manual) path(slugify(e.target.value));
            }}
          />
        </label>
        <label>
          Sequence URL
          <div className="av-prefix">
            <small>anveio.com{profilePath(team.slug)}/</small>
            <input
              aria-label="Sequence URL"
              required
              maxLength={70}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              value={slug}
              onChange={(e) => {
                path(e.target.value);
                lock(true);
              }}
            />
          </div>
        </label>
        <label>
          Description
          <textarea
            rows={2}
            maxLength={3000}
            value={description}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        <div>
          <h3>Meeting order</h3>
          <p>Choose two to five team links. A fixed host can attend only one segment.</p>
        </div>
        <div className="av-surface av-rows">
          {ids.map((id, i) => (
            <div key={i} className="av-item av-sequence-step">
              <label>
                Meeting {i + 1}
                <select
                  aria-label={"Meeting " + (i + 1)}
                  value={id}
                  required
                  onChange={(ev) => select(ids.map((x, j) => (i === j ? ev.target.value : x)))}
                >
                  <option value="">Choose a link</option>
                  {id && !selected[i] && (
                    <option disabled value={id}>
                      Link removed
                    </option>
                  )}
                  {events.map((e) => (
                    <option
                      value={e.id}
                      key={e.id}
                      disabled={!e.enabled || !!e.seats || !!e.recurrence}
                    >
                      {e.title} · {e.lengthInMinutes} min ·{" "}
                      {e.mode === "roundRobin" ? "Round robin" : "Collective"}
                      {!e.enabled ? " · Paused" : e.seats || e.recurrence ? " · Unsupported" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div className="av-actions">
                <button
                  type="button"
                  className="av-icon quiet"
                  aria-label={"Move meeting " + (i + 1) + " up"}
                  disabled={!i}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="av-icon quiet"
                  aria-label={"Move meeting " + (i + 1) + " down"}
                  disabled={i === ids.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="av-icon quiet"
                  aria-label={"Remove meeting " + (i + 1)}
                  disabled={ids.length <= 2}
                  onClick={() => select(ids.filter((_, j) => i !== j))}
                >
                  <X />
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="av-row">
          <button type="button" disabled={ids.length >= 5} onClick={() => select([...ids, ""])}>
            <Plus />
            Add meeting
          </button>
          <small>
            {length} min · {fields.size} custom {fields.size === 1 ? "question" : "questions"}
          </small>
        </div>
        {selected.some((e) => e?.hidden) && (
          <p>Guests will need the direct link because one of these meetings is hidden.</p>
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={task.pending || selected.some((e) => !e)}>
            {current ? "Save sequence" : "Create sequence"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function Collection({ team, data }: Props) {
  const [cursors, visit] = useState<string[]>([]);
  const [id, edit] = useState<string>();
  const [removing, remove] = useState<SequenceDetail>();
  const task = useTask();
  const params = new URLSearchParams({ take: "20" });
  if (cursors.length) params.set("cursor", cursors.at(-1)!);
  const result = useData<Result>(base(team) + "?" + params, true);
  const ready = data.events.some(
    (e) => e.teamId === team.id && e.enabled && !e.recurrence && !e.seats,
  );
  const close = () => {
    edit(undefined);
    remove(undefined);
    task.setError("");
  };
  const done = () => {
    close();
    result.refresh();
  };
  if (result.error)
    return (
      <PageError
        error={result.error}
        reload={() => {
          visit([]);
          result.refresh();
        }}
      />
    );
  if (!result.data) return <Loading />;
  const { sequences, nextCursor } = result.data;
  return (
    <>
      <div className="av-row">
        <h2>{team.name}</h2>
        <button disabled={!ready} className="primary" onClick={() => edit("")}>
          <Plus />
          New sequence
        </button>
      </div>
      {!sequences.length && (
        <div className="av-empty av-surface">
          <Layers3 />
          <h2>No sequences here yet</h2>
          <p>
            Start with a pair of round-robin or collective links. Each link keeps its own approval
            and availability rules.
          </p>
          <a className="av-btn" href={prefix + "/links?team=" + team.id}>
            <Plus />
            New team link
          </a>
        </div>
      )}
      {sequences.map((seq) => (
        <div className="av-surface av-pad av-stack" key={seq.uid}>
          <div className="av-row">
            <div>
              <h2>{seq.title}</h2>
              <p>
                {seq.totalLengthMinutes} min · {seq.segments.length} meetings
              </p>
            </div>
            <div className="av-actions">
              <button
                className="av-icon"
                aria-label={"Edit " + seq.title}
                onClick={() => edit(seq.uid)}
              >
                <Pencil />
              </button>
              <button
                className="av-icon quiet"
                aria-label={"Delete " + seq.title}
                onClick={() => remove(seq)}
              >
                <Trash2 />
              </button>
            </div>
          </div>
          {seq.description && <p>{seq.description}</p>}
          <ol className="av-itinerary">
            {seq.segments.map((seg) => (
              <li key={seg.position}>
                <strong>{seg.title ?? "Removed meeting"}</strong>
                {seg.invalidReason ? (
                  <ErrorLine>{seg.invalidReason.replaceAll("_", " ")}</ErrorLine>
                ) : (
                  <small>
                    {seg.lengthMinutes} min ·{" "}
                    {seg.schedulingType === "collective" ? "Collective" : "Round robin"}
                    {seg.requiresConfirmation ? " · Approval" : ""}
                  </small>
                )}
              </li>
            ))}
          </ol>
          {seq.status === "valid" ? (
            <div className="av-actions">
              <OpenLink href={seq.bookingUrl} />
              <CopyButton text={seq.bookingUrl} />
            </div>
          ) : (
            <p>Review the affected meetings to make this sequence bookable.</p>
          )}
        </div>
      ))}
      {(cursors.length > 0 || nextCursor) && (
        <div className="av-actions end">
          <button disabled={!cursors.length} onClick={() => visit(cursors.slice(0, -1))}>
            Previous
          </button>
          <button
            disabled={!nextCursor}
            onClick={() => nextCursor && visit([...cursors, nextCursor])}
          >
            Next
          </button>
        </div>
      )}
      {id !== undefined && (
        <Editor
          data={data}
          team={team}
          current={sequences.find((seq) => seq.uid === id)}
          close={close}
          done={done}
        />
      )}
      {removing && (
        <Modal title={"Delete " + removing.title + "?"} close={close}>
          <p>The link will close. Existing meetings will remain on the calendar.</p>
          <ErrorLine>{task.error}</ErrorLine>
          <div className="av-actions end">
            <button onClick={close}>Keep sequence</button>
            <button
              className="danger"
              disabled={task.pending}
              onClick={() =>
                task.run(async () => {
                  await manage(base(team) + "/" + removing.uid, {}, "DELETE", removing.version);
                  if (sequences.length === 1 && cursors.length) visit(cursors.slice(0, -1));
                  done();
                })
              }
            >
              Delete sequence
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function SequencesPage({ data, teamId }: { data: Dashboard; teamId: string }) {
  const [selected, choose] = useState(teamId || data.teams[0]?.id);
  const team = data.teams.find((t) => t.id === selected);
  return (
    <div className="av-narrow av-stack">
      <Title
        heading="Sequences"
        sub="Offer back-to-back meetings with one start time and one form."
      >
        <a className="av-btn" href={prefix + "/teams"}>
          Teams
        </a>
        <a className="av-btn" href={prefix + "/links"}>
          Links
        </a>
      </Title>
      {!!data.teams.length && (
        <label>
          Team
          <select value={selected ?? ""} onChange={(ev) => choose(ev.target.value)}>
            {!team && <option value="">Choose a team</option>}
            {data.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {team ? (
        <Collection key={team.id} data={data} team={team} />
      ) : (
        <p>Choose a scheduling team first.</p>
      )}
    </div>
  );
}
