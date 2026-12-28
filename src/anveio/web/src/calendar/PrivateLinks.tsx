import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { privatePath, type LinkContext, type EventType, type PrivateLink } from "./model";
import { absolute, manage, useTask } from "./client";
import { useOwner24HourTime } from "./ownerClock";
import { usePrivateLink } from "./usePrivateLink";
import { privateState } from "./aliasState";
import { ExpiryPicker } from "./ExpiryPicker";
import { deadline, deadlineLabel } from "./deadline";
import { CopyButton, ErrorLine } from "./ui";

type Props = { data: LinkContext; event: EventType; refresh: () => void };
type EditorProps = {
  link?: PrivateLink | undefined;
  event: EventType;
  zone: string;
  finish: (result?: PrivateLink) => void;
};
function Edit({ event, link, zone, finish }: EditorProps) {
  const h24 = useOwner24HourTime();
  const [uses, select] = useState(link?.maxUsageCount ?? 1);
  const [expiresAt, expire] = useState<string | null>(link?.expiresAt ?? "");
  const [unlimited, toggle] = useState(uses === -1);
  const task = useTask();
  const update = usePrivateLink(event.id);
  const now = Date.now();
  const limit = deadline({ ...event, options: link?.timeOptions?.starts }, { expiresAt });
  const past = !!limit && Date.parse(limit) <= now;
  const invalid =
    expiresAt === null ||
    past ||
    (!unlimited && (!Number.isInteger(uses) || uses < 1 || uses > 10000));
  const reopen =
    link && privateState(event, link, now).isExpired && !past && (unlimited || uses > link.uses);
  const closes = link && !unlimited && uses <= link.uses;
  function save() {
    if (invalid) return;
    void task.run(async () => {
      const saved = await update(
        { maxUsageCount: unlimited ? -1 : uses, expiresAt: expiresAt || null },
        link ? (link.version ?? 1) : event.version,
        link?.id,
      );
      finish(saved);
    });
  }
  return (
    <form
      className="av-alias-card av-stack"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <strong>{link ? "Edit private link" : "New private link"}</strong>
      {link?.timeOptions ? (
        <small>One booking from {link.timeOptions.starts.length} offered times.</small>
      ) : (
        <>
          <div className="av-row">
            <label>
              Booking limit
              <input
                type="number"
                min={1}
                max={10000}
                step={1}
                required
                disabled={unlimited}
                value={unlimited || !uses ? "" : uses}
                onChange={(e) => select(Number(e.target.value))}
              />
            </label>
            <label className="av-check">
              <input
                type="checkbox"
                checked={unlimited}
                onChange={(e) => {
                  toggle(e.target.checked);
                  if (uses < 1) select(Math.max(1, (link?.uses ?? 0) + 1));
                }}
              />
              Unlimited
            </label>
          </div>
        </>
      )}
      <ExpiryPicker
        value={expiresAt}
        choose={expire}
        zone={zone}
        now={now}
        limit={limit}
        h24={h24}
        privateLink
      />
      <small>
        Times in {zone.replaceAll("_", " ")}.{" "}
        {link && "Saving releases temporary holds on this link."}
      </small>
      {limit && !expiresAt && !past && (
        <small>Booking closes {deadlineLabel(limit, zone, h24)}.</small>
      )}
      <ErrorLine>
        {past ? "The deadline has passed. Check the link and expiry time." : task.error}
      </ErrorLine>
      {reopen && <p>This makes the same URL usable again. Anyone with it can book.</p>}
      {closes && (
        <p>
          The link already has {link.uses} {link.uses === 1 ? "booking" : "bookings"}. This limit
          will close it.
        </p>
      )}
      <div className="av-actions end">
        <button type="button" disabled={task.pending} onClick={() => finish()}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={task.pending || invalid}>
          {task.pending
            ? "Saving…"
            : reopen
              ? "Reopen private link"
              : closes
                ? "Close private link"
                : link
                  ? "Save private link"
                  : "Create private link"}
        </button>
      </div>
    </form>
  );
}
export function PrivateLinks({ event, data, refresh }: Props) {
  const h24 = useOwner24HourTime();
  const zone = data.profile.timeZone;
  const [editing, edit] = useState<PrivateLink | "new">();
  const [removing, revoke] = useState<PrivateLink>();
  const [saved, select] = useState("");
  const task = useTask();
  const list = data.links.filter((l) => l.eventTypeId === event.id).reverse();
  const now = Date.now();
  function finish(result?: PrivateLink) {
    edit(undefined);
    select(result?.id ?? "");
    if (result || editing !== "new") refresh();
  }
  function remove(link: PrivateLink) {
    void task.run(async () => {
      await manage(
        "event-types/" + event.id + "/private-links/" + link.id,
        {},
        "DELETE",
        link.version ?? 1,
      );
      revoke(undefined);
      refresh();
    });
  }
  return (
    <section className="av-stack av-private-links" aria-label="Private links">
      <div className="av-row">
        <h3>Private links</h3>
        {!editing && !removing && (
          <button
            type="button"
            onClick={() => {
              select("");
              edit("new");
            }}
          >
            <Plus />
            New private link
          </button>
        )}
      </div>
      <p>
        These URLs stay off your profile. Anyone with one can book until it expires or reaches its
        limit.
      </p>
      {editing ? (
        <Edit
          event={event}
          link={editing === "new" ? undefined : editing}
          finish={finish}
          zone={zone}
        />
      ) : (
        list.map((l) => {
          const { used, expired, isExpired, close } = privateState(event, l, now);
          const label = l.id.slice(0, 8);
          const blocked = isExpired || !event.enabled;
          const url = absolute(privatePath(l.id));
          return (
            <div key={l.id} className="av-alias-card av-stack">
              <div className="av-row">
                <strong>
                  {l.uses} / {l.maxUsageCount === -1 ? "∞" : l.maxUsageCount} used
                </strong>
                <span className="av-badge">
                  {used
                    ? "Limit reached"
                    : expired
                      ? "Expired"
                      : event.enabled
                        ? "Active"
                        : "Paused"}
                </span>
              </div>
              {l.timeOptions && (
                <small>
                  {l.timeOptions.starts.length} specific times · {l.timeOptions.lengthInMinutes} min
                </small>
              )}
              <small>
                {close
                  ? (expired ? "Expired " : "Closes ") + deadlineLabel(close, zone, h24)
                  : "No expiry date"}
              </small>
              {saved === l.id && <span role="status">Private link saved</span>}
              <div className="av-copy">
                <input
                  aria-label={"Private link " + label}
                  readOnly
                  value={url}
                  onFocus={(e) => e.target.select()}
                />
                {!blocked && <CopyButton compact label={"Copy private link " + label} text={url} />}
                {!removing && (
                  <>
                    {!(l.timeOptions && isExpired) && (
                      <button
                        className="av-icon"
                        title="Edit private link"
                        aria-label={"Edit private link " + label}
                        onClick={() => edit(l)}
                      >
                        <Pencil />
                      </button>
                    )}
                    <button
                      className="av-icon danger"
                      aria-label={"Revoke private link " + label}
                      title="Revoke private link"
                      onClick={() => {
                        task.setError("");
                        revoke(l);
                      }}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
              {removing?.id === l.id && (
                <>
                  <p>
                    Revoke this URL and release its temporary holds? Existing bookings will stay on
                    the calendar.
                  </p>
                  <ErrorLine>{task.error}</ErrorLine>
                  <div className="av-actions end">
                    <button
                      type="button"
                      disabled={task.pending}
                      onClick={() => {
                        revoke(undefined);
                        refresh();
                      }}
                    >
                      Keep private link
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={task.pending}
                      onClick={() => remove(removing)}
                    >
                      Confirm revocation
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
