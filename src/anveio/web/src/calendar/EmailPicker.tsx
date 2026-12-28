import { useState } from "react";
import { Check, Link2, X } from "lucide-react";
import { usePrivateLink } from "./usePrivateLink";
import { absolute, local, useData, useTask } from "./client";
import {
  type EventType,
  type Listing,
  type PrivateLink,
  type LinkContext,
  linkOwner,
  privatePath,
} from "./model";
import { clock, dateIn, dayLabel, monthAt } from "./time";
import { downloadDraft } from "./emailDraft";
import { suggestions, type Suggestions } from "./emailSuggestions";
import { deadline } from "./deadline";
import { TimeGrid } from "./TimeGrid";
import { useSlotWindow } from "./useSlotWindow";
import { CopyButton, ErrorLine, Loading, Month, OpenLink, PageError, TimeFormat, Zone } from "./ui";

export function EmailCard({ input }: { input: Suggestions }) {
  const email = suggestions(input);
  return (
    <div className="av-stack">
      <section aria-label="Email preview" className="av-email-card av-surface av-pad av-stack">
        {email.headers.map((h, i) =>
          i === 0 ? (
            <h2 className="av-subheading" key={i}>
              {h}
            </h2>
          ) : (
            <small key={i}>{h}</small>
          ),
        )}
        {email.days.map((day) => (
          <div className="av-stack" key={day.name}>
            <strong>{day.name}</strong>
            <div className="av-actions">
              {day.links.map((link) => (
                <a
                  className="av-btn"
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  key={link.start}
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        ))}
        <a className="av-under" href={email.href} target="_blank" rel="noreferrer">
          {email.all}
        </a>
        <small>Anveio Calendar</small>
      </section>
      <div className="av-actions">
        <CopyButton label="Copy for email" text={email.text} html={email.html} />
        <CopyButton label="Copy plain text" text={email.text} />
        <CopyButton label="Copy HTML" text={email.html} />
        <button type="button" onClick={() => downloadDraft(email)}>
          Download draft (.eml)
        </button>
      </div>
      <small>
        {local() ? "These links work only on this computer. " : ""}Paste into your email editor or
        open the file in a mail app. The draft has no recipient. Anveio sends nothing.
      </small>
    </div>
  );
}

type Props = { event: EventType; data: LinkContext; url: string; refresh: () => void };
export function EmailPicker(props: Props) {
  const { event, data } = props;
  const path = event.options
    ? "i/" + event.id
    : "public/" + linkOwner(event, data) + "/" + event.slug;
  const result = useData<Listing>(path);
  if (result.error) return <PageError error={result.error} reload={result.refresh} />;
  if (!result.data) return <Loading />;
  return <Pick {...props} info={result.data} />;
}

function Pick({ event: e, data, url, refresh, info }: Props & { info: Listing }) {
  const [zone, setZone] = useState(
    info.lockTimeZoneToggleOnBookingPage ? info.timeZone : data.profile.timeZone,
  );
  const [duration, setDuration] = useState(info.lengthInMinutes);
  const [selected, pick] = useState("");
  const [page, move] = useState("");
  const [h24, format] = useState(data.profile.timeFormat === 24);
  const [starts, choose] = useState<string[]>([]);
  const [restricted, save] = useState<PrivateLink>();
  const createLink = usePrivateLink(e.id);
  const task = useTask();
  const query = new URLSearchParams({
    eventTypeId: info.id,
    timeZone: zone,
    duration: String(duration),
    format: "range",
  });
  if (!info.oneOff) {
    query.set("start", info.firstDay);
    query.set("end", info.lastDay);
  }
  const slots = useSlotWindow({
    oneOff: info.oneOff,
    query,
    zone,
    from: info.firstDay,
    to: info.lastDay,
    page,
    selected,
    span: 1,
  });
  const durations = [...new Set([info.lengthInMinutes, ...info.lengthInMinutesOptions])].sort(
    (a, b) => a - b,
  );
  const stamps = restricted?.timeOptions?.starts ?? starts;
  const cutoff = restricted
    ? deadline({
        expiresAt: info.bookBy,
        options: stamps,
        minimumBookingNotice: e.minimumBookingNotice,
      })
    : info.bookBy;
  const input: Suggestions = {
    title: info.title,
    url: restricted ? absolute(privatePath(restricted.id)) : url,
    duration,
    zone,
    starts: stamps,
    h24,
    limited: !!restricted || info.oneOff,
    cutoff,
  };
  function toggle(value: string) {
    choose((prev) =>
      prev.includes(value) ? prev.filter((t) => t !== value) : [...prev, value].sort(),
    );
  }
  function create() {
    void task.run(async () => {
      const link = await createLink(
        { timeOptions: { starts, lengthInMinutes: duration }, maxUsageCount: 1 },
        info.version,
      );
      save(link);
      refresh();
    });
  }
  if (restricted)
    return (
      <div className="av-stack">
        <h3>Single-use invite ready</h3>
        <p>Only the selected times can be booked. The invitation closes after one choice.</p>
        <div className="av-copy">
          <input
            readOnly
            aria-label="Private invitation link"
            value={input.url}
            onFocus={(ev) => ev.target.select()}
          />
          <CopyButton text={input.url} />
        </div>
        <EmailCard input={input} />
        <OpenLink href={input.url} label="Open invite" />
      </div>
    );
  return (
    <div className="av-stack">
      <p>
        {info.oneOff
          ? "Pick the times to include in the message. Your invite still offers all remaining choices."
          : "Choose available times to suggest in your email. Guests can see the full schedule unless you create a single-use invite."}
      </p>
      <div className="av-actions">
        <label>
          Duration
          <select
            aria-label="Email duration"
            disabled={durations.length === 1 || task.pending}
            value={duration}
            onChange={(ev) => {
              setDuration(Number(ev.target.value));
              choose([]);
              pick("");
              move("");
            }}
          >
            {durations.map((n) => (
              <option key={n} value={n}>
                {n} min
              </option>
            ))}
          </select>
        </label>
        <Zone
          value={zone}
          choose={(z) => {
            setZone(z);
            move("");
            pick("");
          }}
          locked={info.lockTimeZoneToggleOnBookingPage || task.pending}
        />
        <TimeFormat h24={h24} set={format} />
      </div>
      {slots.error ? (
        <PageError error={slots.error} reload={slots.refresh} />
      ) : !slots.dateIndexReady ? (
        <Loading />
      ) : slots.empty ? (
        <p>No times are currently available.</p>
      ) : (
        <div className={"av-surface av-email-pick" + (info.oneOff ? " short" : "")}>
          {!info.oneOff && (
            <Month
              date={slots.day}
              month={slots.month}
              weekStart={info.weekStart}
              zone={zone}
              min={slots.min}
              max={slots.max}
              enabled={(d) => slots.dates.includes(d)}
              marked={(d) => starts.some((t) => dateIn(t, zone) === d)}
              move={(m) => {
                move(m);
                pick("");
              }}
              pick={(d) => {
                pick(d);
                move(monthAt(d));
              }}
            />
          )}
          <div className="av-time-list">
            <h2>{slots.day ? dayLabel(slots.day) : "Available times"}</h2>
            <TimeGrid
              label="Times to share"
              key={slots.day}
              fallback={!slots.data ? <Loading /> : <p>Try another month.</p>}
            >
              {slots.times.map((t) => (
                <button
                  key={t.start}
                  aria-pressed={starts.includes(t.start)}
                  disabled={task.pending}
                  onClick={() => toggle(t.start)}
                >
                  {starts.includes(t.start) && <Check />}
                  {info.oneOff ? dayLabel(dateIn(t.start, zone)) + " · " : ""}
                  {clock(t.start, zone, h24, true)}
                </button>
              ))}
            </TimeGrid>
          </div>
        </div>
      )}
      {!!starts.length && (
        <>
          <div className="av-actions">
            {starts.map((t) => (
              <button
                className="av-chip"
                key={t}
                disabled={task.pending}
                onClick={() => toggle(t)}
                aria-label={"Remove " + dayLabel(dateIn(t, zone)) + " " + clock(t, zone, h24, true)}
              >
                {dayLabel(dateIn(t, zone))} · {clock(t, zone, h24, true)} <X />
              </button>
            ))}
          </div>
          {!info.oneOff && !info.recurrence && (
            <div className="av-row av-wrap">
              <small>
                {starts.length > 3
                  ? "Choose up to three times for a single-use link."
                  : "Want to limit your guest to these times?"}
              </small>
              <button
                className="primary"
                onClick={create}
                disabled={starts.length > 3 || task.pending}
              >
                <Link2 />
                Create single-use invite
              </button>
            </div>
          )}
          <ErrorLine>{task.error}</ErrorLine>
          <EmailCard input={input} />
        </>
      )}
    </div>
  );
}
