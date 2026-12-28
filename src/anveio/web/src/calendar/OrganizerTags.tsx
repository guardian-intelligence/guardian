import { useState } from "react";
import { Tag, Plus, X } from "lucide-react";
import { distinctTags, tagKey } from "./model";
import { RequestError, manage, useTask } from "./client";
import { ErrorLine } from "./ui";

type Tagged = { tags?: string[] | undefined };
export const allTags = (items: Tagged[]) =>
  distinctTags(items.flatMap((item) => item.tags ?? [])).sort((a, b) => a.localeCompare(b));
function shade(name: string) {
  let hue = 0;
  for (const c of tagKey(name)) hue = (hue * 17 + c.codePointAt(0)!) % 360;
  return hue;
}
function Dot({ name }: { name: string }) {
  const color = shade(name);
  return (
    <span
      className="av-tag-dot"
      aria-hidden
      style={{
        backgroundColor: "light-dark(hsl(" + color + " 55% 40%),hsl(" + color + " 65% 70%))",
      }}
    />
  );
}
export function TagBadges({ tags }: Tagged) {
  return tags?.length ? (
    <span className="av-private-tags">
      {distinctTags(tags).map((t) => (
        <span className="av-badge" key={t}>
          <Dot name={t} />
          {t}
        </span>
      ))}
    </span>
  ) : null;
}
type Props = {
  item: Tagged & { version: number };
  path: string;
  options: string[];
  refresh: () => void;
  link?: boolean;
};
export function OrganizerTags({ item, link, options, path, refresh }: Props) {
  const [draft, edit] = useState<{ version: number; tags: string[]; value: string }>();
  const task = useTask();
  const open = () => {
    edit({ version: item.version, tags: item.tags ?? [], value: "" });
    task.setError("");
  };
  if (!draft)
    return (
      <div className="av-actions">
        <TagBadges tags={item.tags} />
        <button className="quiet" onClick={open}>
          <Tag />
          {item.tags?.length ? "Edit tags" : "Add tags"}
        </button>
      </div>
    );
  const { version, tags, value } = draft,
    term = value.trim();
  const stale = version !== item.version;
  const names = new Set(tags.map(tagKey));
  const result = term ? distinctTags([...tags, term]) : tags;
  const allowed = result.length <= 16;
  const choices = options
    .filter((t) => !names.has(tagKey(t)) && tagKey(t).includes(tagKey(term)))
    .slice(0, 10);
  const add = (s: string) => {
    if (tags.length < 16 && s) edit({ ...draft, tags: distinctTags([...tags, s]), value: "" });
  };
  return (
    <form
      className="av-stack av-subgroup"
      aria-label="Private tags"
      inert={task.pending}
      onSubmit={(ev) => {
        ev.preventDefault();
        if (stale || !allowed || task.pending) return;
        void task.run(async () => {
          try {
            await manage(path, { tags: result }, link ? "PATCH" : "POST", version);
            edit(undefined);
            refresh();
          } catch (error) {
            if (error instanceof RequestError && error.status === 412) refresh();
            throw error;
          }
        });
      }}
    >
      <div>
        <strong>Private tags</strong>
        <p>
          {link
            ? "New bookings inherit these tags. Existing bookings keep theirs."
            : "Only you can see these tags. Changing them leaves the booking link unchanged."}
        </p>
      </div>
      {!!tags.length && (
        <div className="av-actions">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              className="av-chip"
              aria-label={"Remove tag " + t}
              onClick={() => edit({ ...draft, tags: tags.filter((s) => s !== t) })}
            >
              <Dot name={t} />
              {t}
              <X />
            </button>
          ))}
        </div>
      )}
      <div className="av-tag-entry">
        <input
          placeholder="Find or create a tag"
          aria-label="Tag name"
          maxLength={40}
          value={value}
          onChange={(ev) => edit({ ...draft, value: ev.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add(term);
            }
          }}
        />
        <button
          type="button"
          className="av-icon"
          aria-label="Add tag"
          disabled={!term || names.has(tagKey(term)) || !allowed}
          onClick={() => add(term)}
        >
          <Plus />
        </button>
      </div>
      {tags.length < 16 && choices.length > 0 && (
        <div className="av-actions">
          {choices.map((t) => (
            <button className="av-chip" type="button" key={t} onClick={() => add(t)}>
              <Dot name={t} />
              {t}
            </button>
          ))}
        </div>
      )}
      {tags.length === 16 && <small>Remove a tag before adding another.</small>}
      <ErrorLine>
        {stale
          ? "Tags may have changed. Cancel and reopen this editor to review the latest version."
          : task.error}
      </ErrorLine>
      <div className="av-actions end">
        <button type="button" onClick={() => edit(undefined)}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={stale || !allowed || task.pending}>
          Save tags
        </button>
      </div>
    </form>
  );
}
