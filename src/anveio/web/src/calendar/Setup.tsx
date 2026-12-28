import { useRef, useState } from "react";
import { ArrowLeft, CalendarCheck, Clock3 } from "lucide-react";
import { api, useTask } from "./client";
import { prefix } from "./model";
import type { SetupDetails } from "./onboarding.server";
import { WeeklyHours } from "./ScheduleHours";
import { dateIn, dayLabel, deviceZone, weekdays } from "./time";
import { ErrorLine, Title, Toggle, Zone } from "./ui";

export default function Setup({ data, refresh }: { data: SetupDetails; refresh: () => void }) {
  const [initial] = useState(data);
  const [name, setName] = useState(initial.name);
  const [username, setUser] = useState(initial.username);
  const [zone, setZone] = useState(initial.timeZone);
  const [same, match] = useState(initial.timeZone === initial.schedule.timeZone);
  const [workZone, workIn] = useState(initial.schedule.timeZone);
  const [changed, change] = useState(false);
  const [hours, edit] = useState(() =>
    weekdays.map((day) =>
      initial.schedule.availability
        .filter((row) => row.days.includes(day))
        .map(({ startTime, endTime }) => ({ startTime, endTime })),
    ),
  );
  const [stage, show] = useState<"profile" | "hours" | "ready">("profile");
  const heading = useRef<HTMLHeadingElement>(null);
  const task = useTask();
  const [accept, confirm] = useState(false);
  const stale = initial.version !== data.version;
  const address = username.trim();
  const addressChanging = address !== initial.username && initial.hasLinks;
  const displayZone = same ? zone : workZone;
  const local = deviceZone();
  const error = !name.trim()
    ? "Enter your name."
    : !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(address)
      ? "Use lowercase letters, digits and single hyphens."
      : "";
  function go(to: typeof stage) {
    show(to);
    task.setError("");
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    });
  }
  function save() {
    void task.run(async () => {
      await api("me/onboarding", {
        owner: true,
        method: "PATCH",
        version: initial.version,
        body: {
          completedOnboarding: true,
          username: address,
          setup: {
            name,
            timeZone: zone,
            scheduleTimeZone: displayZone,
            ...(changed
              ? {
                  availability: hours.flatMap((rows, i) =>
                    rows.map((row) => ({ ...row, days: [weekdays[i]] })),
                  ),
                }
              : {}),
          },
        },
      });
      go("ready");
      refresh();
    });
  }
  const weekly = hours.filter((row) => row.length).length;
  const sources = initial.imported;
  if (stage === "ready")
    return (
      <section className="av-surface av-result av-stack">
        <span className="av-success">
          <CalendarCheck />
        </span>
        <h1 tabIndex={-1} ref={heading}>
          Your calendar is ready
        </h1>
        <p>
          {name.trim()} · {zone.replaceAll("_", " ")}
        </p>
        <p>
          {weekly
            ? weekly + " regular " + (weekly === 1 ? "day" : "days") + " a week"
            : "Date overrides only"}{" "}
          · {initial.schedule.name}
        </p>
        <div className="av-actions">
          <a className="av-btn primary" href={prefix}>
            Create a one-off invite
          </a>
          <a className="av-btn" href={prefix + "/apps"}>
            Review calendars
          </a>
        </div>
        <small>No links were created or invitations sent.</small>
      </section>
    );
  return (
    <div className="av-narrow">
      <Title heading="Calendar setup" sub="Your profile and the hours you want to offer.">
        <a href={prefix} className="av-btn quiet">
          <ArrowLeft />
          Back to calendar
        </a>
      </Title>
      <div className="av-surface av-fields av-setup">
        <div className="av-row">
          <h2 ref={heading} tabIndex={-1}>
            {stage === "profile" ? "Your details" : "Your schedule"}
          </h2>
          <small>{stage === "profile" ? "1 of 2" : "2 of 2"}</small>
        </div>
        {stage === "profile" ? (
          <>
            <label>
              Your display name
              <input
                maxLength={80}
                value={name}
                autoComplete="name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Public booking address
              <span className="av-prefix">
                <small>anveio.com/calendar/p/</small>
                <input
                  aria-label="Public username"
                  autoCapitalize="none"
                  maxLength={70}
                  value={username}
                  onChange={(e) => {
                    setUser(e.target.value);
                    confirm(false);
                  }}
                />
              </span>
            </label>
            {addressChanging && (
              <Toggle
                label="I understand existing public links will change"
                checked={accept}
                onChange={confirm}
              />
            )}
            <div className="av-stack">
              <strong>Your time zone</strong>
              <Zone value={zone} choose={setZone} />
              {zone !== local && (
                <button className="quiet av-use-device" onClick={() => setZone(local)}>
                  Use device zone · {local.replaceAll("_", " ")}
                </button>
              )}
            </div>
            <div className="av-stack av-setup-note">
              <strong>
                <Clock3 />
                Conflict checks
              </strong>
              <p>
                {initial.liveCheck
                  ? "Google free/busy checks are configured."
                  : "No live calendar is connected."}{" "}
                {sources
                  ? sources +
                    " selected calendar " +
                    (sources === 1 ? "file." : "files.") +
                    " File imports are snapshots."
                  : "Bookings, held times and local blocks are checked."}
              </p>
              {initial.coverageEnd && (
                <p>
                  A file has limited coverage from{" "}
                  {dayLabel(dateIn(initial.coverageEnd, zone), "full")}.
                </p>
              )}
            </div>
            <ErrorLine>{error}</ErrorLine>
            <div className="av-actions end">
              <button
                className="primary"
                disabled={!!error || (addressChanging && !accept) || stale}
                onClick={() => go("hours")}
              >
                Continue
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Use your default schedule, {initial.schedule.name}, for reusable links and
              suggestions. You can still offer individual times outside these hours.
            </p>
            <Toggle label="Use my time zone for working hours" checked={same} onChange={match} />
            {same ? (
              <small>{zone.replaceAll("_", " ")}</small>
            ) : (
              <Zone value={workZone} choose={workIn} />
            )}
            {displayZone !== initial.schedule.timeZone && (
              <small>
                Working hours move from {initial.schedule.timeZone.replaceAll("_", " ")} to{" "}
                {displayZone.replaceAll("_", " ")}. Existing bookings keep their times.
              </small>
            )}
            <WeeklyHours
              days={hours}
              update={(value) => {
                change(true);
                edit(value);
              }}
              firstDay={initial.weekStart}
            />
            {!!initial.schedule.overrides && (
              <small>Your existing date overrides will be kept.</small>
            )}
            {!weekly && !initial.schedule.overrides && (
              <p role="status">
                There are no regular hours or overrides. You can create one-off invites, but
                reusable links on this schedule will have no openings.
              </p>
            )}
            <ErrorLine>{task.error}</ErrorLine>
            <div className="av-row">
              <button disabled={task.pending} onClick={() => go("profile")}>
                <ArrowLeft />
                Back
              </button>
              <button className="primary" disabled={task.pending || stale} onClick={save}>
                {task.pending
                  ? "Saving…"
                  : initial.completedOnboarding
                    ? "Save setup"
                    : "Finish setup"}
              </button>
            </div>
          </>
        )}
        {stale && (
          <p role="alert">
            Your profile or hours changed.{" "}
            <a className="av-under" href={prefix + "/setup"}>
              Reload setup
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
