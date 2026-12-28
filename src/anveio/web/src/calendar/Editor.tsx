import { BookingWindowEditor } from "./BookingWindowEditor";
import { weekdays } from "./time";
import { PlaceInput } from "./PlaceInput";
import { DescriptionField } from "./DescriptionField";
import { MeetingDescription } from "./MeetingDescription";
import { publicPlaces, locationSummary } from "./meetingPlaces";
import { MeetingSpacing } from "./InvitePreview";
import { CalendarPrivacy, CalendarName, LinkDestination } from "./CalendarSettings";
import { LinkHosts } from "./LinkHosts";
import { SlotReview } from "./SlotReview";
import { BookingQuestions } from "./BookingQuestions";
import { useState } from "react";
import { ArrowLeft, Clock3, EyeOff, MapPin } from "lucide-react";
import * as v from "valibot";
import { inviteTextFor, defaults, type LinkChange } from "./inviteText";
import type { InitialLink } from "./NewLink";
import { absolute, useData, manage, useTask } from "./client";
import { LinkLayouts } from "./BookingAppearance";
import { PrivateLinks } from "./PrivateLinks";
import { draft } from "./events";
import {
  eventSchema,
  prefix,
  profilePath,
  linkOwner,
  publicPath,
  slugify,
  type LinkContext,
  type EventType,
  type Limits,
} from "./model";
import { Avatar, CopyButton, ErrorLine, OpenLink, Title, Toggle } from "./ui";

export function LimitFields({ value, change }: { value: Limits; change: (l: Limits) => void }) {
  return (
    <div className="av-limits">
      {(["day", "week", "month", "year"] as const).map((k) => (
        <label key={k}>
          Per {k}
          <input
            type="number"
            min="0"
            max="100000"
            placeholder="No limit"
            value={value[k] || ""}
            onChange={(e) => change({ ...value, [k]: +e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
const tabs = [
  "Basics",
  "Availability",
  "Booking form",
  "Confirmation",
  "Appearance",
  "Calendar invites",
  "Seats",
  "Recurring",
  "Limits & buffers",
  "Reschedule & cancel",
  "Privacy",
  "Workflows",
  "Webhooks",
  "Troubleshooter",
  "History",
] as const;
type Tab = (typeof tabs)[number];
export function Editor({
  data,
  existing,
  initial,
  refresh,
}: {
  data: LinkContext;
  existing: EventType | undefined;
  initial?: InitialLink;
  refresh: () => void;
}) {
  const [e, set] = useState(() =>
    existing
      ? draft(existing)
      : (initial ?? {
          ...v.parse(eventSchema, { title: "Quick chat", lengthInMinutes: 30 }),
          inheritLayouts: true,
          slug: "quick-chat",
        }),
  );
  const publicName =
    e.organizerName ?? data.teams.find((t) => t.id === e.teamId)?.name ?? data.profile.name;
  const [manual, setManual] = useState(!!existing || !!initial);
  const [calendarInvites, changeText] = useState(() =>
    existing ? inviteTextFor(data, existing.id) : defaults(),
  );
  const [tab, setTab] = useState<Tab>("Basics");
  const history = useData<LinkChange[]>(
    existing && tab === "History" ? "event-types/" + existing.id + "/history" : "",
    true,
  );
  const [saved, mark] = useState(false);
  const [version, setVersion] = useState(existing?.version);
  const task = useTask();
  function update(patch: Partial<typeof e>) {
    mark(false);
    set({ ...e, ...patch });
  }
  const save = () =>
    task.run(async () => {
      const result = await manage<EventType>(
        existing ? "event-types/" + existing.id : "event-types",
        { ...e, calendarInvites },
        existing ? "PATCH" : "POST",
        version,
      );
      if (!existing) {
        refresh();
        return;
      }
      setVersion(result.version);
      set(draft(result));
      mark(true);
      refresh();
    });
  const group = () => {
    switch (tab) {
      case "Calendar invites":
        return (
          <>
            <p>
              Customize the descriptions in calendar files for each audience. No invites are sent.
            </p>
            {(["host", "guest"] as const).map((key) => {
              const rule = calendarInvites[key];
              const change = (patch: Partial<typeof rule>) => {
                mark(false);
                changeText({ ...calendarInvites, [key]: { ...rule, ...patch } });
              };
              return (
                <section key={key} className="av-stack">
                  <label>
                    {key === "host" ? "Host" : "Guest"} description
                    <select
                      value={rule.mode}
                      onChange={(ev) => change({ mode: ev.target.value as typeof rule.mode })}
                    >
                      <option value="inherit">Use default</option>
                      <option value="standard">Meeting description</option>
                      <option value="custom">Custom</option>
                    </select>
                  </label>
                  {rule.mode === "custom" && (
                    <label>
                      Template
                      <textarea
                        aria-label={key === "host" ? "Host template" : "Guest template"}
                        rows={5}
                        maxLength={5000}
                        value={rule.template}
                        onChange={(ev) => change({ template: ev.target.value })}
                      />
                    </label>
                  )}
                </section>
              );
            })}
            <small>
              Use {"{ATTENDEE}, {HOST}, {LOCATION}, {EVENT_DATE}, {EVENT_TIME}"} or {"{LINK_TITLE}"}
              .
            </small>
          </>
        );
      case "Workflows":
      case "Webhooks":
        return (
          <>
            <p>Set up local previews for this link. No data leaves Anveio.</p>
            {existing ? (
              <a href={prefix + "/workflows?tab=" + tab.toLowerCase() + "&link=" + existing.id}>
                Manage {tab.toLowerCase()}
              </a>
            ) : (
              <p>Create your link first.</p>
            )}
          </>
        );
      case "Troubleshooter":
        return existing ? (
          <>
            <p>Check a time using the last saved version of your link.</p>
            <SlotReview event={existing} data={data} />
          </>
        ) : (
          <p>Create this link to check available times.</p>
        );
      case "History":
        return (
          <>
            <ErrorLine>{history.error}</ErrorLine>
            {!existing && <p>Changes appear here after you save this link.</p>}
            {history.data?.map((row) => (
              <div key={row.id} className="av-stack">
                <strong>
                  {row.action.replaceAll("_", " ")} · v{row.version}
                </strong>
                <small>{new Date(row.at).toLocaleString()}</small>
                {row.action !== "created" && <p>{row.changed.join(", ")}</p>}
                <hr />
              </div>
            ))}
          </>
        );
      case "Basics":
        return (
          <>
            <label>
              Title
              <input
                value={e.title}
                maxLength={120}
                onChange={(ev) =>
                  update({
                    title: ev.target.value,
                    ...(!manual ? { slug: slugify(ev.target.value) } : {}),
                  })
                }
              />
            </label>
            <label>
              URL
              <div className="av-prefix">
                <small>anveio.com{profilePath(linkOwner(e, data))}/</small>
                <input
                  value={e.slug}
                  onChange={(ev) => {
                    setManual(true);
                    update({ slug: ev.target.value });
                  }}
                  maxLength={70}
                />
              </div>
            </label>
            <DescriptionField value={e} change={update} />
            <label>
              Duration in minutes
              <input
                type="number"
                min="1"
                max="1440"
                value={e.lengthInMinutes || ""}
                onChange={(ev) => update({ lengthInMinutes: +ev.target.value })}
              />
            </label>
            <div className="av-actions">
              <small>Also offer</small>
              {[15, 30, 45, 60, 90, 120]
                .filter((n) => n !== e.lengthInMinutes)
                .map((n) => (
                  <button
                    key={n}
                    aria-pressed={e.lengthInMinutesOptions.includes(n)}
                    onClick={() =>
                      update({
                        lengthInMinutesOptions: e.lengthInMinutesOptions.includes(n)
                          ? e.lengthInMinutesOptions.filter((x) => x !== n)
                          : [...e.lengthInMinutesOptions, n],
                      })
                    }
                  >
                    {n}m
                  </button>
                ))}
            </div>
            <PlaceInput
              value={e.location}
              locations={e.locations ?? []}
              hidden={e.hideLocation}
              simpleOnly={e.mode !== "personal" || !!e.seats}
              change={(location, locations) => update({ location, locations })}
            />
            <LinkDestination e={e} update={update} />
            {(e.mode !== "personal" || !!data.teams.length || !!data.hosts.length) && (
              <LinkHosts data={data} e={e} update={update} existing={existing} />
            )}
          </>
        );
      case "Availability":
        return (
          <>
            <Toggle
              label="Optimize start times"
              hint="Fit more options between busy times. Round starts when there’s room."
              checked={!!e.showOptimizedSlots}
              onChange={(showOptimizedSlots) => update({ showOptimizedSlots })}
            />
            <label>
              Schedule
              <select
                value={e.scheduleId ?? ""}
                onChange={(ev) => update({ scheduleId: ev.target.value || null })}
              >
                <option value="">
                  {e.mode === "personal" ? "Use default schedule" : "Use each host’s schedule"}
                </option>
                {data.schedules.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name} · {s.timeZone}
                  </option>
                ))}
              </select>
            </label>
            {e.mode !== "personal" && e.scheduleId && (
              <small>All hosts use this schedule for this link.</small>
            )}
            <a href={prefix + "/availability"}>Manage working hours and overrides</a>
            <BookingWindowEditor
              value={e}
              zone={
                e.timeZone ??
                data.schedules.find((s) => (e.scheduleId ? s.id === e.scheduleId : s.isDefault))
                  ?.timeZone ??
                data.profile.timeZone
              }
              update={update}
            />
            <label>
              Slot interval in minutes
              <input
                type="number"
                min={1}
                max={1440}
                value={e.slotInterval ?? ""}
                placeholder="Match duration"
                onChange={(ev) => update({ slotInterval: +ev.target.value || undefined })}
              />
            </label>
            <label>
              Offset from opening in minutes
              <input
                type="number"
                min={0}
                max={1439}
                value={e.offsetStart}
                onChange={(ev) => update({ offsetStart: +ev.target.value })}
              />
            </label>
            <Toggle
              label="Show only the first available time each day"
              checked={e.onlyShowFirstAvailableSlot}
              onChange={(onlyShowFirstAvailableSlot) => update({ onlyShowFirstAvailableSlot })}
            />
          </>
        );
      case "Booking form":
        return <BookingQuestions value={e} change={update} seated={!!e.seats} />;
      case "Confirmation":
        return (
          <>
            <CalendarName e={e} update={update} host={publicName} />
            {e.seats || e.recurrence ? (
              <p>Guest proposals require a link without seats or repeats.</p>
            ) : (
              <>
                <Toggle
                  label="Let attendees propose multiple times"
                  hint="Guests choose a set of times. You confirm one in Bookings."
                  checked={!!e.bookingProposalCount}
                  onChange={(yes) => update({ bookingProposalCount: yes ? 3 : null })}
                />
                {e.bookingProposalCount && (
                  <label>
                    Number of times
                    <select
                      value={e.bookingProposalCount}
                      onChange={(ev) => update({ bookingProposalCount: Number(ev.target.value) })}
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {!e.bookingProposalCount && (
              <Toggle
                label="Require approval"
                hint="Hold each requested time until you accept or decline it in Bookings."
                checked={!!e.confirmationPolicy}
                onChange={(yes) => update({ confirmationPolicy: yes ? { type: "always" } : null })}
              />
            )}
          </>
        );
      case "Appearance":
        return (
          <>
            <LinkLayouts
              profile={data.profile}
              value={e.layouts}
              personal={!e.teamId && e.mode === "personal"}
              inherit={e.inheritLayouts === true}
              update={update}
            />
            <label>
              Start of week
              <select
                value={e.weekStart ?? ""}
                onChange={(ev) =>
                  update({ weekStart: (ev.target.value as (typeof weekdays)[number]) || null })
                }
              >
                <option value="">Account default</option>
                {weekdays.map((day) => (
                  <option key={day}>{day}</option>
                ))}
              </select>
            </label>
            <label>
              Link color
              <input
                type="color"
                value={e.color}
                onChange={(ev) => update({ color: ev.target.value })}
              />
            </label>
            <label>
              Tags, separated by commas
              <input
                value={e.tags.join(",")}
                onChange={(ev) =>
                  update({ tags: ev.target.value ? ev.target.value.split(",") : [] })
                }
              />
            </label>
            <Toggle
              label="Lock time zone on booking page"
              checked={e.lockTimeZoneToggleOnBookingPage}
              onChange={(lockTimeZoneToggleOnBookingPage) =>
                update({ lockTimeZoneToggleOnBookingPage })
              }
            />
          </>
        );
      case "Seats":
        return (
          <>
            <Toggle
              label="Offer seats"
              hint="One seat per guest. Turning this on disables repeat meetings and extra guests."
              checked={!!e.seats}
              onChange={(yes) =>
                update(
                  yes
                    ? {
                        seats: {
                          seatsPerTimeSlot: 5,
                          showAvailabilityCount: true,
                          showAttendeeInfo: false,
                        },
                        allowGuests: false,
                        recurrence: null,
                        bookingProposalCount: null,
                      }
                    : { seats: null },
                )
              }
            />
            {e.seats && (
              <>
                <label>
                  Seats per time
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={e.seats.seatsPerTimeSlot || ""}
                    onChange={(ev) =>
                      update({ seats: { ...e.seats!, seatsPerTimeSlot: +ev.target.value } })
                    }
                  />
                </label>
                <Toggle
                  label="Share attendee names"
                  hint="Confirmed guests can see names of others who booked with this on. Email addresses stay private."
                  checked={!!e.seats.showAttendeeInfo}
                  onChange={(showAttendeeInfo) =>
                    update({ seats: { ...e.seats!, showAttendeeInfo } })
                  }
                />
                <Toggle
                  label="Show remaining seats"
                  checked={e.seats.showAvailabilityCount}
                  onChange={(showAvailabilityCount) =>
                    update({ seats: { ...e.seats!, showAvailabilityCount } })
                  }
                />
              </>
            )}
          </>
        );
      case "Recurring":
        if (e.seats) return <p>Turn off seats before setting up a repeating meeting.</p>;
        return (
          <>
            <Toggle
              label="Repeat meetings"
              hint="All selected occurrences must be available."
              checked={!!e.recurrence}
              onChange={(yes) =>
                update({
                  ...(yes ? { bookingProposalCount: null } : {}),
                  recurrence: yes ? { frequency: "weekly", interval: 1, occurrences: 4 } : null,
                })
              }
            />
            {e.recurrence && (
              <>
                <label>
                  Frequency
                  <select
                    value={e.recurrence.frequency}
                    onChange={(ev) =>
                      update({
                        recurrence: {
                          ...e.recurrence!,
                          frequency: ev.target.value as "weekly" | "monthly" | "yearly",
                        },
                      })
                    }
                  >
                    <option>weekly</option>
                    <option>monthly</option>
                    <option>yearly</option>
                  </select>
                </label>
                <label>
                  Interval
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={e.recurrence.interval}
                    onChange={(ev) =>
                      update({ recurrence: { ...e.recurrence!, interval: +ev.target.value } })
                    }
                  />
                </label>
                <label>
                  Maximum occurrences
                  <input
                    type="number"
                    min="2"
                    max="52"
                    value={e.recurrence.occurrences}
                    onChange={(ev) =>
                      update({ recurrence: { ...e.recurrence!, occurrences: +ev.target.value } })
                    }
                  />
                </label>
              </>
            )}
          </>
        );
      case "Limits & buffers":
        return (
          <>
            <MeetingSpacing
              value={{
                minimumBookingNotice: e.minimumBookingNotice,
                beforeEventBuffer: e.beforeEventBuffer,
                afterEventBuffer: e.afterEventBuffer,
              }}
              change={update}
            />
            <label>
              Active bookings per guest
              <input
                type="number"
                min={0}
                value={e.bookerActiveBookingsLimit || ""}
                placeholder="No limit"
                onChange={(ev) => update({ bookerActiveBookingsLimit: +ev.target.value })}
              />
            </label>
            <h3>Booking count limits</h3>
            <LimitFields
              value={e.bookingLimitsCount}
              change={(bookingLimitsCount) => update({ bookingLimitsCount })}
            />
            <h3>Booked minute limits</h3>
            <LimitFields
              value={e.bookingLimitsDuration}
              change={(bookingLimitsDuration) => update({ bookingLimitsDuration })}
            />
          </>
        );
      case "Reschedule & cancel":
        return (
          <>
            <Toggle
              label="Allow guests to cancel"
              checked={!e.disableCancelling}
              onChange={(yes) => update({ disableCancelling: !yes })}
            />
            <Toggle
              label="Allow guests to reschedule"
              checked={!e.disableRescheduling}
              onChange={(yes) => update({ disableRescheduling: !yes })}
            />
            {!e.disableRescheduling && (
              <>
                <label>
                  Rescheduling cutoff in minutes
                  <input
                    type="number"
                    min="0"
                    max="525600"
                    placeholder="No cutoff"
                    value={e.reschedulingCutoff || ""}
                    onChange={(ev) => update({ reschedulingCutoff: Number(ev.target.value) })}
                  />
                  <small>
                    Guests can change their time up to this many minutes before the start. Leave
                    blank for no cutoff.
                  </small>
                </label>
                <Toggle
                  label="Allow rescheduling past meetings"
                  checked={!!e.allowReschedulingPastBookings}
                  onChange={(allowReschedulingPastBookings) =>
                    update({ allowReschedulingPastBookings })
                  }
                  hint="After the original start, allow a new time for the same booking."
                />
              </>
            )}
            <Toggle
              label="Allow rebooking after cancellation"
              checked={!!e.allowReschedulingCancelledBookings}
              onChange={(allowReschedulingCancelledBookings) =>
                update({ allowReschedulingCancelledBookings })
              }
              hint="Offer a fresh booking from the cancelled receipt if its link is still usable."
            />
            <label>
              Require a cancellation reason
              <select
                value={e.cancellationReasonPolicy ?? "none"}
                onChange={(ev) =>
                  update({
                    cancellationReasonPolicy: ev.target.value as typeof e.cancellationReasonPolicy,
                  })
                }
              >
                <option value="none">Optional</option>
                <option value="host">Host only</option>
                <option value="attendee">Attendee only</option>
                <option value="both">Both</option>
              </select>
            </label>
          </>
        );
      case "Privacy":
        return (
          <>
            <CalendarPrivacy e={e} update={update} />
            <Toggle
              label="Hide from public page"
              hint="Anyone with the direct URL can still book."
              checked={e.hidden}
              onChange={(hidden) => update({ hidden })}
            />
            <Toggle
              label="Show location only after confirmation"
              checked={e.hideLocation}
              onChange={(hideLocation) => update({ hideLocation })}
            />
            <Toggle
              label="Accept bookings"
              checked={e.enabled}
              onChange={(enabled) => update({ enabled })}
            />
            {existing && !existing.options ? (
              <>
                <hr />
                <PrivateLinks data={data} event={existing} refresh={refresh} />
              </>
            ) : (
              !existing && <p>Save this link before creating private links.</p>
            )}
          </>
        );
    }
  };
  return (
    <>
      <Title
        heading={existing ? existing.title : "Add a new link"}
        sub="Set up a reusable booking page."
      >
        <a
          className="av-btn quiet av-editor-back"
          aria-label="Links"
          title="Links"
          href={prefix + "/links"}
        >
          <ArrowLeft />
          <span>Links</span>
        </a>
        {existing && (
          <>
            <OpenLink href={publicPath(existing, data)} />
            <CopyButton label="Copy link" text={absolute(publicPath(existing, data))} />
          </>
        )}
        <button className="primary" disabled={task.pending} onClick={save}>
          {saved ? "Saved" : existing ? "Save" : "Create link"}
        </button>
      </Title>
      <ErrorLine>{task.error}</ErrorLine>
      <div className="av-editor">
        <nav aria-label="Link settings" className="av-stack">
          {tabs.map((key) => (
            <div key={key} className="av-editor-tab">
              {key === "Basics" ? (
                <small>Setup</small>
              ) : key === "Booking form" ? (
                <small>Booking experience</small>
              ) : key === "Limits & buffers" ? (
                <small>Policies</small>
              ) : key === "Workflows" ? (
                <small>Automation</small>
              ) : null}
              <button className="quiet" aria-pressed={key === tab} onClick={() => setTab(key)}>
                {key}
              </button>
            </div>
          ))}
        </nav>
        <section className="av-surface av-fields">
          <h2>{tab}</h2>
          {group()}
        </section>
        <aside className="av-surface av-summary">
          <Avatar
            name={publicName}
            url={!e.teamId && publicName === data.profile.name ? data.profile.avatarUrl : undefined}
          />
          <span>{publicName}</span>
          <h2>{e.title}</h2>
          <MeetingDescription value={e} preview />
          <div className="av-line">
            <Clock3 />
            {e.lengthInMinutes} min
          </div>
          {(e.location || !!e.locations?.length) && (
            <div className="av-line">
              <MapPin />
              {locationSummary(publicPlaces(e)) ||
                (e.hideLocation ? "Provided after confirmation" : e.location)}
            </div>
          )}
          {e.hidden && (
            <div className="av-line">
              <EyeOff />
              Hidden
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
