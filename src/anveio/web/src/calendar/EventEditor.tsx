import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { manage, useTask } from "./client";
import type { EventConfig, Gathering, NewEvent } from "./eventModel";
import { slugify, type Dashboard, type Question } from "./model";
import { Fields } from "./QuestionsUI";
import { dayAt, instants, iso, today, wall } from "./time";
import { ErrorLine, Modal, Toggle, Zone } from "./ui";

export function localValue(at: string, zone: string) {
  const parts = wall(at, zone);
  return parts.date + "T" + parts.time;
}
export function asInstant(input: string, zone: string) {
  const [date, time] = input.split("T");
  if (!date || !time) throw new Error("Choose a date and time.");
  const options = instants(date, time, zone);
  if (!options.length) throw new Error("This time does not exist in the selected time zone.");
  if (options.length > 1)
    throw new Error("This local time occurs twice. Choose another time or use UTC.");
  return iso(options[0]!);
}
type Props = {
  data: Dashboard;
  zone: string;
  existing?: Gathering | undefined;
  close: () => void;
  done: (e: Gathering) => void;
};
export function EventEditor({ zone: home, existing: e, close, done, data }: Props) {
  const [teamId, pickTeam] = useState(e?.teamId ?? "");
  const [selected, pick] = useState(
    (e?.hosts ?? []).map((x) => x.userId).filter((id) => id !== "owner"),
  );
  const [present, credit] = useState(e?.showPresentedBy ?? true);
  const team = data.teams.find((t) => t.id === teamId);
  const [title, setTitle] = useState(e?.title ?? "");
  const [slug, link] = useState(e?.slug ?? "");
  const [manual, lock] = useState(!!e);
  const [description, describe] = useState(e?.description ?? "");
  const [zone, setZone] = useState(e?.timeZone ?? home);
  const day = dayAt(today(zone), 7);
  const [start, begin] = useState(e ? localValue(e.sessions[0]!.startTime, zone) : day + "T16:00");
  const [end, finish] = useState(e ? localValue(e.sessions[0]!.endTime, zone) : day + "T17:00");
  const [repeat, interval] = useState<"none" | "daily" | "weekly" | "monthly">("none");
  const [count, times] = useState(4);
  const [place, setPlace] = useState("");
  const [online, setOnline] = useState(false);
  const [category, theme] = useState<EventConfig["category"]>(e?.category ?? "meetup");
  const [visibility, setVisibility] = useState(e?.visibility === "UNLISTED");
  const [capacity, limit] = useState(e?.capacity ?? 0);
  const [waitlist, setWait] = useState(e?.waitlistEnabled ?? false);
  const [auto, offer] = useState(e?.autoOffer ?? true);
  const [approval, review] = useState(e?.requiresApproval ?? false);
  const [list, guests] = useState<EventConfig["guestList"]>(e?.guestList ?? "count");
  const [opens, setOpens] = useState(
    e?.registrationOpensAt ? localValue(e.registrationOpensAt, zone) : "",
  );
  const [closes, setCloses] = useState(
    e?.registrationClosesAt ? localValue(e.registrationClosesAt, zone) : "",
  );
  const [questions, ask] = useState<Question[]>(e?.registrationFields ?? []);
  const [agenda, update] = useState<NonNullable<NewEvent["schedule"]>>(e?.schedule ?? []);
  const task = useTask();
  const save = () =>
    task.run(async () => {
      const details = {
        title,
        description,
        slug,
        category,
        timeZone: zone,
        visibility: visibility ? ("UNLISTED" as const) : ("PUBLIC" as const),
        capacity: capacity || null,
        waitlistEnabled: !!capacity && waitlist,
        requiresApproval: approval,
        autoOffer: auto,
        guestList: list,
        hosts: selected.map((userId) => ({ userId })),
        showPresentedBy: present,
        registrationFields: questions,
        registrationOpensAt: opens ? asInstant(opens, zone) : null,
        registrationClosesAt: closes ? asInstant(closes, zone) : null,
        schedule: agenda,
      };
      if (e) {
        const changes =
          e.kind === "single" &&
          (start !== localValue(e.sessions[0]!.startTime, e.timeZone) ||
            end !== localValue(e.sessions[0]!.endTime, e.timeZone) ||
            zone !== e.timeZone)
            ? { startTime: asInstant(start, zone), endTime: asInstant(end, zone) }
            : {};
        done(
          await manage<Gathering>("events/" + e.id, { ...details, ...changes }, "PATCH", e.version),
        );
      } else {
        const input: NewEvent = {
          ...details,
          startTime: asInstant(start, zone),
          endTime: asInstant(end, zone),
          kind: repeat === "none" ? "single" : "series",
          ...(repeat !== "none" ? { repeat: { frequency: repeat, count } } : {}),
          locations: !place.trim()
            ? []
            : online
              ? [{ type: "link", link: place }]
              : [{ type: "address", address: place }],
        };
        done(await manage<Gathering>(teamId ? "teams/" + teamId + "/events" : "events", input));
      }
    });
  return (
    <Modal title={e ? "Edit event" : "New event"} close={close} wide>
      <form
        className="av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          void save();
        }}
      >
        <label>
          Event title
          <input
            maxLength={120}
            required
            placeholder="Design meetup"
            value={title}
            onChange={(ev) => {
              setTitle(ev.target.value);
              if (!manual) link(slugify(ev.target.value));
            }}
          />
        </label>
        <label>
          Event URL
          <div className="av-prefix">
            <small>{location.host}/calendar/e/</small>
            <input
              aria-label="Event URL"
              disabled={e?.state === "published"}
              value={slug}
              required
              maxLength={70}
              onChange={(ev) => {
                link(ev.target.value);
                lock(true);
              }}
            />
          </div>
        </label>
        {(!!data.teams.length || !!teamId) && (
          <div className="av-subgroup av-stack">
            <label>
              Organizer
              <select
                disabled={!!e}
                value={teamId}
                onChange={(ev) => {
                  pickTeam(ev.target.value);
                  pick([]);
                }}
              >
                <option value="">Personal · {data.profile.name}</option>
                {data.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {team && (
              <>
                <small>You host every session. Select the other hosts whose time to block.</small>
                {data.hosts
                  .filter((h) => team.hostIds.includes(h.id))
                  .map((h) => (
                    <label className="av-check" key={h.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(h.id)}
                        onChange={(ev) =>
                          pick(
                            ev.target.checked
                              ? [...selected, h.id]
                              : selected.filter((id) => id !== h.id),
                          )
                        }
                      />
                      {h.name}
                    </label>
                  ))}
              </>
            )}
          </div>
        )}
        <label>
          About the event
          <textarea
            maxLength={2000}
            rows={3}
            value={description}
            onChange={(ev) => describe(ev.target.value)}
          />
        </label>
        <div className="av-row">
          <label>
            Category
            <select value={category} onChange={(ev) => theme(ev.target.value as typeof category)}>
              <option value="meetup">Meetup</option>
              <option value="conference">Conference</option>
              <option value="sports">Sports</option>
              <option value="music">Music</option>
            </select>
          </label>
          <Zone value={zone} choose={setZone} />
        </div>
        {e?.kind !== "series" && (
          <div className="av-dates">
            <label>
              Starts
              <input
                type="datetime-local"
                required
                value={start}
                onChange={(ev) => begin(ev.target.value)}
              />
            </label>
            <label>
              Ends
              <input
                type="datetime-local"
                required
                value={end}
                onChange={(ev) => finish(ev.target.value)}
              />
            </label>
          </div>
        )}
        {!e && (
          <>
            <div className="av-row">
              <label>
                Repeat
                <select
                  value={repeat}
                  onChange={(ev) => interval(ev.target.value as typeof repeat)}
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </label>
              {repeat !== "none" && (
                <label>
                  Sessions
                  <input
                    type="number"
                    value={count || ""}
                    onChange={(ev) => times(+ev.target.value)}
                    min={2}
                    max={52}
                    required
                  />
                </label>
              )}
            </div>
            <div className="av-row">
              <label>
                {online ? "Meeting URL" : "Location"}
                <input
                  type={online ? "url" : "text"}
                  value={place}
                  placeholder={online ? "https://…" : "Address or venue"}
                  onChange={(ev) => setPlace(ev.target.value)}
                />
              </label>
              <Toggle
                label="Online"
                checked={online}
                onChange={(value) => {
                  setOnline(value);
                  setPlace("");
                }}
              />
            </div>
          </>
        )}
        <hr />
        <h3>Attendance</h3>
        <label>
          Capacity
          <input
            type="number"
            min={1}
            max={100000}
            value={capacity || ""}
            placeholder="Unlimited"
            onChange={(ev) => limit(+ev.target.value)}
          />
        </label>
        {!!capacity && <Toggle label="Waitlist" checked={waitlist} onChange={setWait} />}
        {!!capacity && waitlist && (
          <Toggle
            label="Offer released seats automatically"
            hint="The next eligible guest has ten minutes to confirm on their private receipt."
            checked={auto}
            onChange={offer}
          />
        )}
        <Toggle label="Show presenter and hosts" checked={present} onChange={credit} />
        <Toggle label="Require approval" checked={approval} onChange={review} />
        <Toggle
          label="Unlisted event"
          hint="People with the direct link can still register."
          checked={visibility}
          onChange={setVisibility}
        />
        <label>
          Guest list
          <select value={list} onChange={(ev) => guests(ev.target.value as typeof list)}>
            <option value="hidden">Hidden</option>
            <option value="count">Show count</option>
            <option value="names">Show count and opted-in names</option>
          </select>
        </label>
        <details>
          <summary>Registration window</summary>
          <div className="av-dates">
            <label>
              Opens
              <input
                type="datetime-local"
                value={opens}
                onChange={(ev) => setOpens(ev.target.value)}
              />
            </label>
            <label>
              Closes
              <input
                type="datetime-local"
                value={closes}
                onChange={(ev) => setCloses(ev.target.value)}
              />
            </label>
          </div>
        </details>
        <details>
          <summary>Registration form · {questions.length} custom</summary>
          <Fields rows={questions} change={ask} title="Registration questions" />
        </details>
        <details>
          <summary>Schedule · {agenda.length} items</summary>
          <div className="av-stack">
            {agenda.map((a, i) => (
              <div className="av-rule" key={i}>
                <label>
                  Time label
                  <input
                    value={a.timeLabel ?? ""}
                    maxLength={50}
                    onChange={(ev) =>
                      update(
                        agenda.map((r, j) =>
                          j === i ? { ...a, timeLabel: ev.target.value || null } : r,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Session title
                  <input
                    required
                    value={a.content}
                    onChange={(ev) =>
                      update(
                        agenda.map((r, j) => (j === i ? { ...a, content: ev.target.value } : r)),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className="av-icon"
                  aria-label="Remove item"
                  onClick={() => update(agenda.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="start"
              onClick={() => update([...agenda, { content: "", timeLabel: null }])}
            >
              <Plus />
              Add item
            </button>
          </div>
        </details>
        <ErrorLine>{task.error}</ErrorLine>
        <button className="primary large" disabled={task.pending}>
          {e ? "Save changes" : "Save draft"}
        </button>
      </form>
    </Modal>
  );
}
