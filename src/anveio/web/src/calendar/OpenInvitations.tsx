import { useOwner24HourTime } from "./ownerClock";
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { explanation } from "./InvitePreview";
import type { InviteCheck } from "./restrictions";
import { absolute, manage, useData, useTask, useLiveChecks } from "./client";
import { deadline, deadlineLabel } from "./deadline";
import { prefix, publicPath } from "./model";
import type { BookingIndex } from "./bookingViews";
import { iso, MINUTE, rangeLabel } from "./time";
import { CopyButton, OpenLink, ErrorLine } from "./ui";

type Props = { data: BookingIndex; refresh: () => void };
export function OpenInvitations({ data, refresh }: Props) {
  const h24 = useOwner24HourTime();
  const [now, setNow] = useState(Date.now);
  const [release, setRelease] = useState<string>();
  const task = useTask();
  const [expanded, setExpanded] = useState(false);
  const checks = useData<{ id: string; version: number; options: InviteCheck[] }[]>(
    expanded ? "invites/availability/open" : "",
    true,
  );
  useLiveChecks(expanded, checks.refresh);
  const status = new Map(checks.data?.map((item) => [item.id, item]));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const zone = data.profile.timeZone;
  const open = data.invites
    .flatMap((e) => {
      if (!e.options) return [];
      const ends = deadline(e);
      if (!ends || ends <= iso(now)) return [];
      return [
        {
          e,
          ends,
          starts: e.options.filter((t) => Date.parse(t) > now + e.minimumBookingNotice * MINUTE),
        },
      ];
    })
    .sort((a, b) => a.ends.localeCompare(b.ends));
  if (!open.length) return null;
  const free = (e: BookingIndex["invites"][number]) =>
    task.run(async () => {
      await manage("invites/" + e.id, { holdOptions: false }, "PATCH", e.version);
      setRelease(undefined);
      checks.refresh();
      refresh();
    });
  return (
    <details
      className="av-subgroup av-offers"
      onToggle={(ev) => setExpanded(ev.currentTarget.open)}
    >
      <summary>
        Open one-off invites <span className="av-count">{open.length}</span>
        <ChevronDown />
      </summary>
      {checks.error && (
        <div className="av-actions">
          <ErrorLine>{checks.error}</ErrorLine>
          <button onClick={checks.refresh}>Retry</button>
        </div>
      )}
      <div className="av-rows">
        {open.map(({ e, ends, starts }) => {
          const link = publicPath(e, data);
          const item = status.get(e.id);
          const outdated = !!checks.data && e.mode === "personal" && item?.version !== e.version;
          const available = item?.options.filter((o) => o.available).length;
          const unavailable = !outdated && available === 0;
          return (
            <section className="av-item" key={e.id} aria-label={e.title + " invite"}>
              <div className="av-item-body">
                <div className="av-actions">
                  <strong>{e.title}</strong>
                  <span className="av-badge">
                    {e.holdOptions ? "Times reserved" : "Shared availability"}
                  </span>
                </div>
                {outdated && (
                  <div className="av-actions">
                    <small>This invitation has changed.</small>
                    <button
                      onClick={() => {
                        checks.refresh();
                        refresh();
                      }}
                    >
                      Refresh invitations
                    </button>
                  </div>
                )}
                {!outdated && available !== undefined && available < starts.length && (
                  <small className={unavailable ? "av-no-choice" : undefined}>
                    {unavailable
                      ? "No times currently available"
                      : available + " of " + starts.length + " times available"}
                  </small>
                )}
                {starts.map((t) => {
                  const check = !outdated && item?.options.find((o) => o.start === t);
                  const blocked = check && !check.available;
                  return (
                    <p key={t}>
                      <span className={blocked ? "av-unavailable" : undefined}>
                        {rangeLabel(t, iso(Date.parse(t) + e.lengthInMinutes * MINUTE), zone, h24)}
                      </span>
                      {blocked && <small> · {explanation(check)}</small>}
                    </p>
                  );
                })}
                <small>
                  Accept by {deadlineLabel(ends, zone, h24)} · {zone}
                </small>
              </div>
              {release === e.id ? (
                <div className="av-stack">
                  <p>
                    The invite will stay open. Other links can take these times unless a guest is
                    completing the form.
                  </p>
                  <div className="av-actions">
                    <button disabled={task.pending} onClick={() => setRelease(undefined)}>
                      Keep reserved
                    </button>
                    <button
                      className="primary"
                      disabled={task.pending}
                      onClick={() => void free(e)}
                    >
                      Release times
                    </button>
                  </div>
                  <ErrorLine>{task.error}</ErrorLine>
                </div>
              ) : (
                <div className="av-actions">
                  {e.holdOptions && (
                    <button
                      onClick={() => {
                        setRelease(e.id);
                        task.setError("");
                      }}
                    >
                      Release holds
                    </button>
                  )}
                  {e.mode === "personal" && (
                    <a className="av-btn quiet" href={prefix + "/invitation/" + e.id}>
                      View status
                    </a>
                  )}
                  <a className="av-btn" href={prefix + "/edit/" + e.id}>
                    Edit
                  </a>
                  <OpenLink compact href={link} />
                  {!outdated && !unavailable && (e.mode !== "personal" || item) && (
                    <CopyButton compact text={absolute(link)} />
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </details>
  );
}
