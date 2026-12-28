import { useState } from "react";
import { Check, Copy, Shuffle, UserRound, Users } from "lucide-react";
import * as v from "valibot";
import {
  eventSchema,
  prefix,
  profilePath,
  slugify,
  type LinkContext,
  type EventType,
} from "./model";
import { draft } from "./events";
import { ErrorLine, Modal } from "./ui";

const choices = [
  ["roundRobin", "Round robin", "Assign one available host.", Shuffle],
  ["collective", "Collective", "Find time with all selected hosts.", Users],
  ["template", "Template", "Start from a reusable link.", Copy],
  ["personal", "For myself", "Book time on my schedule.", UserRound],
] as const;
export type InitialLink = ReturnType<typeof draft>;
export function NewLink({
  data,
  close,
  start,
}: {
  data: LinkContext;
  close: () => void;
  start: (d: InitialLink) => void;
}) {
  const [title, rename] = useState("");
  const [slug, path] = useState("");
  const [manual, lock] = useState(false);
  const [duration, minutes] = useState(30);
  const seed = data.teams.find((t) => t.id === new URLSearchParams(location.search).get("team"));
  const [teamId, selectTeam] = useState(seed?.id ?? "");
  const [mode, choose] = useState<EventType["mode"] | "template">(seed ? "roundRobin" : "personal");
  const [source, base] = useState("");
  const [error, fail] = useState("");
  const reusable = data.events.filter((e) => !e.options);
  const multi = !!data.teams.length || data.hosts.length >= 2;
  const types = choices.filter(
    ([key]) => key === "personal" || (key === "template" ? reusable.length > 0 : multi),
  );
  const teamMode = mode === "collective" || mode === "roundRobin";
  const team = data.teams.find(
    (t) =>
      t.id ===
      (teamMode
        ? teamId
        : mode === "template"
          ? reusable.find((e) => e.id === source)?.teamId
          : null),
  );
  const needsTeam = teamMode && (team ? !team.hostIds.length : data.hosts.length < 2);
  const submit = () => {
    const template = reusable.find((e) => e.id === source);
    if (!title.trim() || !slug || !duration || duration > 1440)
      return fail("Enter a title, URL and duration.");
    if (data.events.some((e) => (e.teamId ?? null) === (team?.id ?? null) && e.slug === slug))
      return fail("This URL is taken. Choose another.");
    if (needsTeam) return fail("Choose a personal link or add at least two hosts first.");
    if (mode === "template" && !template) return fail("Choose a reusable link as the template.");
    const initial =
      mode === "template" && template
        ? draft(template)
        : v.parse(eventSchema, {
            title,
            lengthInMinutes: duration,
            mode,
            hostIds:
              mode === "personal"
                ? []
                : (team?.hostIds ?? data.hosts.map((h) => h.id).slice(0, 100)),
            teamId: team?.id ?? null,
            inheritLayouts: mode === "personal" && !team,
            assignAllTeamMembers: !!team,
          });
    start({ ...initial, title, slug, lengthInMinutes: duration, expiresAt: null, enabled: true });
  };
  return (
    <Modal title="Add a new link" close={close} wide>
      <form
        className="av-fields av-newlink"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label>
          Title
          <input
            autoFocus
            required
            value={title}
            maxLength={120}
            placeholder="Quick chat"
            onChange={(e) => {
              rename(e.target.value);
              if (!manual) path(slugify(e.target.value));
              fail("");
            }}
          />
        </label>
        <label>
          URL
          <div className="av-prefix">
            <small>anveio.com{profilePath(team?.slug ?? data.profile.username)}/</small>
            <input
              aria-label="URL"
              value={slug}
              maxLength={70}
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              onChange={(e) => {
                path(e.target.value);
                lock(true);
                fail("");
              }}
            />
          </div>
        </label>
        <label>
          Duration
          <div className="av-minutes">
            <input
              required
              min={1}
              max={1440}
              type="number"
              value={duration || ""}
              onChange={(e) => minutes(+e.target.value)}
            />
            <small>minutes</small>
          </div>
        </label>
        {types.length > 1 && (
          <div className="av-link-types" role="group" aria-label="Link type">
            {types.map(([key, label, description, Icon]) => (
              <button
                key={key}
                aria-pressed={key === mode}
                type="button"
                onClick={() => {
                  choose(key);
                  fail("");
                }}
              >
                <span className="av-row">
                  <Icon />
                  {mode === key && <Check />}
                </span>
                <strong>{label}</strong>
                <small>{description}</small>
              </button>
            ))}
          </div>
        )}
        {teamMode && !!data.teams.length && (
          <label>
            Scheduling team
            <select value={teamId} onChange={(e) => selectTeam(e.target.value)}>
              <option value="">My profile</option>
              {data.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {needsTeam && (
          <p>
            {team ? "Add at least one host to this team in " : "Set up two or more hosts in "}
            <a href={prefix + "/teams"}>Teams</a> to schedule together.
          </p>
        )}
        {mode === "template" &&
          (reusable.length ? (
            <label>
              Use settings from
              <select required value={source} onChange={(e) => base(e.target.value)}>
                <option value="">Select a link</option>
                {reusable.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>Save a reusable link first to use its settings as a template.</p>
          ))}
        <ErrorLine>{error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" className="quiet" onClick={close}>
            Close
          </button>
          <button className="primary" disabled={needsTeam || (mode === "template" && !source)}>
            Continue
          </button>
        </div>
      </form>
    </Modal>
  );
}
