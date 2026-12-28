import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { manage, useData, useTask } from "./client";
import { Backdrop, Photo } from "./EventArtwork";
import {
  patterns,
  type EventBackground,
  type Gathering,
  type Presenter,
  type CoverImage,
} from "./eventModel";
import { ErrorLine, Modal } from "./ui";

function FileControl({
  label,
  choose,
  disabled,
}: {
  label: string;
  choose: (file: File) => void;
  disabled: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="file"
        aria-label={label}
        disabled={disabled}
        accept="image/png,image/jpeg,image/webp"
        onChange={(ev) => {
          const file = ev.target.files?.[0];
          ev.target.value = "";
          if (file) choose(file);
        }}
      />
    </label>
  );
}
function Urls({
  title,
  rows,
  limit,
  set,
}: {
  title: string;
  rows: { url: string; label?: string | null }[];
  limit: number;
  set: (rows: { url: string; label?: string | null }[]) => void;
}) {
  return (
    <div className="av-stack">
      {rows.map((row, i) => (
        <div className="av-row av-wrap" key={i}>
          <label>
            {title === "stream"
              ? "Live stream URL"
              : title === "profile"
                ? "Profile URL"
                : "Media URL"}
            <input
              type="url"
              value={row.url}
              required
              pattern="https://.+"
              maxLength={2048}
              placeholder="https://"
              onChange={(ev) =>
                set(rows.map((item, j) => (i === j ? { ...row, url: ev.target.value } : item)))
              }
            />
          </label>
          {title === "media" && (
            <label>
              Label
              <input
                maxLength={120}
                value={row.label ?? ""}
                onChange={(ev) =>
                  set(
                    rows.map((item, j) =>
                      i === j ? { ...row, label: ev.target.value || null } : item,
                    ),
                  )
                }
              />
            </label>
          )}
          <button
            type="button"
            className="av-icon"
            aria-label={"Remove " + title}
            onClick={() => set(rows.filter((_, j) => j !== i))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {rows.length < limit && (
        <button type="button" className="start" onClick={() => set([...rows, { url: "" }])}>
          <Plus />
          Add {title}
        </button>
      )}
    </div>
  );
}
type StoredPhoto = { avatarUrl: string; attached: boolean; id: string };
const initialColors: EventBackground["colors"] = ["#a4e3cc", "#0b756b", "#2952d3"];
export function EventPageEditor({
  event: e,
  close,
  refresh,
}: {
  event: Gathering;
  close: () => void;
  refresh: () => void;
}) {
  const path = "events/" + e.id;
  const task = useTask();
  const [revision, version] = useState(e.version);
  const [cover, replace] = useState(e.cover);
  const [theme, choose] = useState(e.theme ?? "auto");
  const [background, style] = useState(e.background ?? null);
  const [people, list] = useState(e.lineup?.people ?? []);
  const [schedule, program] = useState(e.schedule);
  const [streams, broadcast] = useState(e.liveStreams ?? []);
  const photos = useData<StoredPhoto[]>(path + "/person-avatar", true);
  function changeCover(file?: File) {
    void task.run(async () => {
      if (file) {
        const form = new FormData();
        form.append("file", file);
        replace(await manage<CoverImage>(path + "/cover-image", form, "POST", revision));
      } else {
        await manage(path + "/cover-image", {}, "DELETE", revision);
        replace(undefined);
      }
      version((v) => v + 1);
      refresh();
    });
  }
  function update(i: number, change: Partial<Presenter>) {
    list((rows) => rows.map((row, j) => (j === i ? { ...row, ...change } : row)));
  }
  function attach(file: File, i: number) {
    void task.run(async () => {
      const form = new FormData();
      form.append("file", file);
      update(
        i,
        await manage<{ avatarUrl: string }>(path + "/person-avatar", form, "POST", revision),
      );
      photos.refresh();
    });
  }
  const unused =
    photos.data?.filter(
      (x) =>
        !x.attached &&
        !people.some((p) => p.avatarUrl === x.avatarUrl) &&
        !schedule.some((r) => r.people?.some((p) => p.avatarUrl === x.avatarUrl)),
    ) ?? [];

  return (
    <Modal
      title="Event page"
      wide
      close={() => {
        if (!task.pending) close();
      }}
    >
      <form
        className="av-stack av-art-editor"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(async () => {
            await manage(
              path,
              {
                theme: theme === "auto" ? null : theme,
                background,
                lineup: people.length ? { people } : null,
                liveStreams: streams,
                schedule,
              },
              "PATCH",
              revision,
            );
            close();
          });
        }}
      >
        <section className="av-stack av-subgroup">
          <strong>Event cover</strong>
          <div className={cover ? "av-photo-row" : undefined}>
            {cover && <Photo url={cover.coverImageUrl} privatePhoto alt="Cover" />}
            <div className="av-stack">
              <FileControl label="Upload cover" disabled={task.pending} choose={changeCover} />
              {cover && (
                <button
                  className="start"
                  type="button"
                  disabled={task.pending}
                  onClick={() => changeCover()}
                >
                  Remove cover
                </button>
              )}
            </div>
          </div>
          <small>Cover changes save immediately. JPEG, PNG or WebP up to 10 MB.</small>
        </section>
        <div className="av-row av-wrap">
          <label>
            Theme
            <select value={theme} onChange={(ev) => choose(ev.target.value)}>
              <option value="auto">System</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label>
            Page background
            <select
              value={background?.effect ?? ""}
              onChange={(ev) =>
                style(
                  ev.target.value
                    ? {
                        effect: ev.target.value as EventBackground["effect"],
                        colors: background?.colors ?? initialColors,
                      }
                    : null,
                )
              }
            >
              <option value="">Plain</option>
              {patterns.map((p) => (
                <option key={p} value={p}>
                  {p[0]!.toUpperCase() + p.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {background && (
          <>
            <div className="av-wash">
              <Backdrop config={background} />
            </div>
            <div className="av-row">
              {background.colors.map((color, index) => (
                <label key={index}>
                  Color {index + 1}
                  <input
                    type="color"
                    value={color}
                    onChange={(ev) => {
                      const colors: EventBackground["colors"] = [...background.colors];
                      colors[index] = ev.target.value;
                      style({ ...background, colors });
                    }}
                  />
                </label>
              ))}
            </div>
          </>
        )}
        <hr />
        <h3>Lineup</h3>
        {people.map((p, i) => (
          <div className="av-subgroup av-stack" key={i}>
            <div className="av-row av-wrap">
              <label>
                Speaker name
                <input
                  required
                  maxLength={120}
                  value={p.name}
                  onChange={(ev) => update(i, { name: ev.target.value })}
                />
              </label>
              <label>
                Role
                <input
                  value={p.role ?? ""}
                  maxLength={140}
                  onChange={(ev) => update(i, { role: ev.target.value || null })}
                />
              </label>
              <button
                className="av-icon"
                type="button"
                disabled={task.pending}
                aria-label="Remove speaker"
                onClick={() => list(people.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </button>
            </div>
            {p.avatarUrl ? (
              <div className="av-actions">
                <Photo privatePhoto url={p.avatarUrl} alt="Speaker" />
                <button
                  type="button"
                  disabled={task.pending}
                  onClick={() => update(i, { avatarUrl: null })}
                >
                  Remove photo
                </button>
              </div>
            ) : (
              <>
                <FileControl
                  label="Upload photo"
                  disabled={task.pending}
                  choose={(file) => attach(file, i)}
                />
                <small>
                  Up to 2 MB and 2048 pixels per side. Save the page to show a speaker photo.
                </small>
                {!!photos.data?.length && (
                  <div className="av-actions">
                    {photos.data.map((photo) => (
                      <button
                        key={photo.id}
                        type="button"
                        aria-label="Use saved photo"
                        onClick={() => update(i, { avatarUrl: photo.avatarUrl })}
                      >
                        <Photo privatePhoto url={photo.avatarUrl} />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <Urls title="profile" rows={p.links} limit={5} set={(links) => update(i, { links })} />
            <Urls
              title="media"
              rows={p.media}
              limit={6}
              set={(items) =>
                update(i, { media: items.map((x) => ({ url: x.url, label: x.label ?? null })) })
              }
            />
          </div>
        ))}
        {people.length < 30 && (
          <button
            type="button"
            className="start"
            onClick={() =>
              list([...people, { name: "", role: null, links: [], media: [], avatarUrl: null }])
            }
          >
            <Plus />
            Add speaker
          </button>
        )}
        {!!unused.length && (
          <details className="av-subgroup">
            <summary>Unused photos · {unused.length}</summary>
            <div className="av-audience-list">
              {unused.map((x) => (
                <div className="av-row" key={x.id}>
                  <Photo url={x.avatarUrl} privatePhoto />
                  <button
                    type="button"
                    disabled={task.pending}
                    onClick={() =>
                      void task.run(async () => {
                        await manage(path + "/person-avatar/" + x.id, {}, "DELETE", revision);
                        photos.refresh();
                      })
                    }
                  >
                    Delete unused photo
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
        {schedule.length > 0 && (
          <details className="av-subgroup">
            <summary>Speakers by schedule item</summary>
            <div className="av-audience-list">
              <small>Copies a speaker’s current details to this item.</small>
              {schedule.map((item, i) => {
                const roster = item.people ?? [];
                const set = (next: Presenter[]) =>
                  program(schedule.map((a, j) => (i === j ? { ...item, people: next } : a)));
                return (
                  <div className="av-stack" key={i}>
                    <strong>{item.content}</strong>
                    {roster.map((p, k) => (
                      <div className="av-row" key={k}>
                        {p.name}
                        <button
                          type="button"
                          className="av-icon"
                          aria-label={"Remove " + p.name + " from schedule"}
                          onClick={() => set(roster.filter((_, j) => j !== k))}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                    {roster.length < 10 && (
                      <select
                        aria-label={"Speaker for " + item.content}
                        value=""
                        onChange={(ev) => {
                          if (ev.target.value) set([...roster, people[Number(ev.target.value)]!]);
                        }}
                      >
                        <option value="">Choose from lineup</option>
                        {people.map(
                          (p, j) =>
                            p.name && (
                              <option
                                key={j}
                                value={j}
                                disabled={roster.some((a) => a.name === p.name)}
                              >
                                {p.name}
                              </option>
                            ),
                        )}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        )}
        <hr />
        <h3>Live streams</h3>
        <Urls title="stream" rows={streams} limit={5} set={broadcast} />
        <ErrorLine>{task.error || photos.error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" disabled={task.pending} onClick={close}>
            Close
          </button>
          <button className="primary" disabled={task.pending}>
            {task.pending ? "Saving…" : "Save page"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
