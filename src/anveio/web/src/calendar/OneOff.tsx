import { useLocation } from "@tanstack/react-router";
import { pageAppearance } from "./appearance";
import { suggestedWeek } from "./weekIntent";
import { DescriptionField } from "./DescriptionField";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  CalendarRange,
  CalendarSearch,
  Check,
  Eye,
  ChevronDown,
  Link2,
  Moon,
  Plus,
  X,
} from "lucide-react";
import { InviteQuestions, type FormSettings } from "./BookingQuestions";
import {
  explanation,
  InviteConflicts,
  MeetingSpacing,
  useInvitePreview,
  validSpacing,
} from "./InvitePreview";
import { PlaceInput } from "./PlaceInput";
import { ExpiryPicker } from "./ExpiryPicker";
import { TimeGrid } from "./TimeGrid";
import { deadline } from "./deadline";
import { useSavedInvite } from "./SavedInvite";
import type { DraftRecord } from "./inviteDraft.server";
import { useLiveChecks } from "./client";
import { useInviteSave } from "./InviteSave";
import { prefix, type ComposerSummary, type EventType } from "./model";
import { clock, dateIn, dayAt, dayLabel, hm, instants, iso, monthAt, today } from "./time";
import { ErrorLine, Month, TimeFormat, Title, Toggle, Zone } from "./ui";

const ReviewAlternatives = lazy(() => import("./ReviewAlternatives"));
const GuestPreview = lazy(() => import("./GuestPreview"));
const WeekPicker = lazy(() => import("./WeekPicker"));
const TimeFinder = lazy(() => import("./TimeFinder"));
type ComposerProps = { data: ComposerSummary; existing?: EventType | undefined };
export function OneOff(props: ComposerProps) {
  const [entry, resume] = useState<{ key: number; record: DraftRecord }>();
  return (
    <Composer
      key={entry?.key ?? 0}
      {...props}
      resumed={entry?.record}
      restore={(record) => resume({ record, key: (entry?.key ?? 0) + 1 })}
    />
  );
}
function Composer({
  data,
  existing,
  resumed,
  restore,
}: ComposerProps & { resumed: DraftRecord | undefined; restore: (r: DraftRecord) => void }) {
  const copy = resumed?.draft?.contents;
  const restored = copy?.invitation;
  const composer = useRef<HTMLDivElement>(null);
  const [review, setReview] = useState(false);
  const [details, showDetails] = useState(false);
  const [finder, find] = useState(false);
  const [alternatives, reviewOther] = useState(false);
  const intent = useLocation({ select: (l) => l.state.anveioWeek });
  const [week, showWeek] = useState(() =>
    existing || resumed || data.template ? undefined : suggestedWeek(intent, data.profile.timeZone),
  );
  const [viewing, showGuest] = useState(false);
  const [compare, compareWith] = useState(copy?.comparison ?? "");
  useEffect(() => {
    if (!resumed) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    composer.current
      ?.querySelector<HTMLInputElement>(".av-fields input")
      ?.focus({ preventScroll: true });
  }, [resumed]);
  function jump(to: "calendar" | "times") {
    if (!window.matchMedia("(max-width: 640px)").matches) return;
    setReview(false);
    requestAnimationFrame(() => {
      const section = composer.current?.querySelector<HTMLElement>(
        to === "calendar" ? ".av-month" : ".av-time-list",
      );
      if (!section) return;
      const target = section.querySelector<HTMLElement>(
        to === "calendar" ? ".av-grid button[aria-pressed=true]:enabled" : ".av-change-day",
      );
      (target ?? section.querySelector<HTMLElement>("button:enabled"))?.focus({
        preventScroll: true,
      });
      section.scrollIntoView({ block: "start" });
    });
  }
  const [loadedVersion] = useState(existing?.version);
  const outdated = existing?.version !== loadedVersion;
  const defaults = data.defaults;
  const initial = existing ?? restored ?? data.template;
  const [spacing, setSpacing] = useState({
    minimumBookingNotice: initial?.minimumBookingNotice ?? defaults?.minimumBookingNotice ?? 0,
    beforeEventBuffer: initial?.beforeEventBuffer ?? defaults?.beforeEventBuffer ?? 0,
    afterEventBuffer: initial?.afterEventBuffer ?? defaults?.afterEventBuffer ?? 0,
  });
  const [name, setName] = useState(initial?.organizerName ?? data.profile.name);
  const [title, setTitle] = useState(initial?.title ?? defaults?.title ?? "Quick chat");
  const [duration, setDuration] = useState(
    initial?.lengthInMinutes ?? defaults?.lengthInMinutes ?? 30,
  );
  const [place, setPlace] = useState(
    existing?.location ?? restored?.location ?? defaults?.location ?? "",
  );
  const [locations, setLocations] = useState(existing?.locations ?? restored?.locations ?? []);
  const detailsLabel =
    (name.trim() || "Organizer") +
    " · " +
    (locations.length
      ? locations.length === 1
        ? "1 location"
        : locations.length + " locations"
      : place.trim() || "Add location");
  const [descriptionBlocks, setDescriptionBlocks] = useState(
    existing?.descriptionBlocks ?? restored?.descriptionBlocks ?? null,
  );
  const [description, setDescription] = useState(
    existing?.description ?? restored?.description ?? "",
  );
  const [zone, setZone] = useState(
    initial?.timeZone ?? (intent ? undefined : data.travel?.current) ?? data.profile.timeZone,
  );
  const [confirm, setConfirm] = useState(
    initial ? !!initial.confirmationPolicy : (defaults?.requireApproval ?? false),
  );
  const [holding, hold] = useState(initial?.holdOptions ?? defaults?.holdOptions ?? true);
  const [form, setForm] = useState<FormSettings>({
    allowGuests: initial?.allowGuests ?? defaults?.allowGuests ?? true,
    bookingFields: initial?.bookingFields ?? [],
    systemFields: initial?.systemFields,
  });
  const [hidden, setHidden] = useState(initial?.hideLocation ?? !!defaults?.location);
  const [expiry, setExpiry] = useState<string | null>(
    existing?.expiresAt ?? restored?.expiresAt ?? "",
  );
  const [custom, setCustom] = useState(false);
  const [chosen, setChosen] = useState(existing?.options ?? restored?.options ?? []);
  const [now, setNow] = useState(Date.now);
  const earliest = dateIn(now, zone);
  const latest = dayAt(earliest, 730);
  const firstAvailable = chosen.find((t) => dateIn(t, zone) >= earliest);
  const first =
    copy && copy.day >= earliest && copy.day <= latest
      ? copy.day
      : firstAvailable
        ? dateIn(firstAvailable, zone)
        : dayAt(earliest, 1);
  const [day, setDay] = useState(first);
  const travel = data.travel?.dates.find(
    (t) => t.startDate <= day && (!t.endDate || day <= t.endDate),
  );
  function changeZone(v: string) {
    const visible = chosen.find((t) => dateIn(t, zone) === day);
    const target = visible ? dateIn(visible, v) : day;
    const next = target < today(v) ? today(v) : target;
    setZone(v);
    setDay(next);
    if (next !== day) move(monthAt(next));
    setExtra("");
    setError("");
  }
  const [month, move] = useState(monthAt(first));
  const [h24, format] = useState(copy?.h24 ?? defaults?.h24 ?? data.profile.timeFormat === 24);
  const [extra, setExtra] = useState("");
  useLiveChecks(true, () => setNow(Date.now()));
  useEffect(() => {
    // On waking a tab, yesterday can be disabled and even outside the
    // visible month. Move only the picker. Never shift an offered instant
    // or attach an unfinished wall time to a different date.
    if (day >= earliest) return;
    setDay(earliest);
    move(monthAt(earliest));
    setExtra("");
  }, [day, earliest]);
  const { error, pending, setError, result, save, recover } = useInviteSave(
    existing?.id,
    h24,
    (code) => {
      if (code === "stale_draft") draft.requireReview();
      preview.refresh();
    },
    compare,
  );
  const available = useMemo(
    () =>
      Array.from({ length: 25 }, (_, i) => hm(8 * 60 + i * 30)).flatMap((time) =>
        instants(day, time, zone),
      ),
    [day, zone],
  );
  const badDuration = !Number.isInteger(duration) || duration < 1 || duration > 1440;
  const badSpacing = !validSpacing(spacing);
  const customTimes = extra ? instants(day, extra, zone) : [];
  const preview = useInvitePreview({
    enabled: !recover && !result && !badDuration && !badSpacing && !outdated,
    duration,
    zone,
    grid: available,
    chosen,
    extra: customTimes,
    existing,
    spacing,
  });
  const stale = chosen.filter((t) => preview.index.get(t)?.available === false);
  const staleCount = stale.length;
  useEffect(() => {
    if (staleCount) setReview(true);
  }, [staleCount]);
  const outside = chosen.some((t) => preview.index.get(t)?.withinHours === false);
  const unknown = chosen.some((t) => !preview.index.has(t));
  function addCustom(t: number) {
    if (chosen.includes(iso(t))) {
      setError("This time is already selected.");
      return;
    }
    if (toggle(t)) setExtra("");
  }
  function applyChoices(starts: string[]) {
    if (starts.length) {
      const next = dateIn(starts[0]!, zone);
      setDay(next);
      move(monthAt(next));
    }
    setExtra("");
    setChosen(starts.sort());
    setReview(!!starts.length);
    setError("");
    requestAnimationFrame(() => {
      const list = composer.current?.querySelector<HTMLElement>(".av-choices");
      list?.scrollIntoView({ block: "nearest" });
      list?.querySelector<HTMLElement>(".av-chip")?.focus({ preventScroll: true });
    });
  }
  function toggle(t: number) {
    const value = iso(t);
    setError("");
    if (chosen.includes(value)) {
      setChosen(chosen.filter((x) => x !== value));
      return true;
    }
    if (chosen.length >= 3) {
      setError("Remove an option before adding another.");
      return;
    }
    const check = preview.index.get(value);
    if (!check?.available) {
      setError(explanation(check) || "Check availability before adding this time.");
      return false;
    }
    setReview(false);
    setChosen([...chosen, value].sort());
    return true;
  }
  const invitation = {
    title,
    organizerName: name,
    location: place,
    locations,
    description,
    ...(descriptionBlocks ? { descriptionBlocks } : {}),
    options: chosen,
    holdOptions: holding,
    ...spacing,
    timeZone: zone,
    lengthInMinutes: duration,
    confirmationPolicy: confirm ? { type: "always" as const } : null,
    ...form,
    hideLocation: hidden,
    expiresAt: expiry || null,
  };
  const draft = useSavedInvite({
    summary: data.savedDraft,
    initial: resumed,
    restore,
    contents: { invitation, h24, day, comparison: compare || null },
    publishing: pending,
    now,
    clearEditorError: () => setError(""),
    incomplete: badDuration || badSpacing || expiry === null,
  });
  function submit() {
    save(
      draft.draftVersion ? { ...invitation, draftVersion: draft.draftVersion } : invitation,
      loadedVersion,
    );
  }
  if (recover) return recover;
  const cutoff = deadline({
    options: chosen,
    minimumBookingNotice: spacing.minimumBookingNotice,
    expiresAt: expiry,
  });
  const expired = expiry === null || (!!expiry && Date.parse(expiry) <= now);
  const invalid =
    badDuration ||
    badSpacing ||
    unknown ||
    outdated ||
    !chosen.length ||
    !name.trim() ||
    !title.trim() ||
    pending ||
    draft.blocked ||
    stale.length > 0 ||
    expired;
  if (result)
    return (
      <p role="status">
        Saved.{" "}
        <a className="av-under" href={prefix + "/invitation/" + result}>
          View invitation
        </a>
      </p>
    );
  return (
    <>
      <Title
        heading={existing ? "Edit one-off invite" : "One-off invite"}
        sub="Offer up to three times. Your guest picks one."
      >
        {!existing && draft.controls}
        <a className="av-btn quiet" href={prefix + "/links"}>
          <ArrowLeft />
          All links
        </a>
      </Title>
      {!existing && draft.status}
      {existing && !!data.alternatives?.length && !outdated && (
        <div className="av-template-note">
          <span>
            <strong>Guest suggestions</strong> · Only you can change the offer. Saving an edit
            clears these suggestions.
          </span>
          <button
            type="button"
            disabled={pending || badDuration || badSpacing}
            onClick={() => reviewOther(true)}
          >
            Review times
          </button>
          {alternatives && (
            <Suspense fallback={<small role="status">Checking suggestions…</small>}>
              <ReviewAlternatives
                {...{ chosen, existing, duration, spacing, zone, h24 }}
                groups={data.alternatives}
                close={() => reviewOther(false)}
                apply={(starts) => {
                  applyChoices(starts);
                  reviewOther(false);
                }}
              />
            </Suspense>
          )}
        </div>
      )}
      {data.template && !copy && (
        <div className="av-template-note">
          <span>
            <strong>New invite from a template.</strong> Review the title and questions. Choose
            fresh times on your default calendar. Location, description and deadline start empty.
          </span>
          <a className="av-under" href={prefix}>
            Start fresh
          </a>
        </div>
      )}
      <div className="av-surface av-composer" ref={composer}>
        <div
          className="av-choose"
          onFocusCapture={() => {
            if (review) setReview(false);
          }}
        >
          <section className="av-fields">
            <label>
              Meeting title
              <input
                placeholder="Quick chat"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
              />
            </label>
            <label>
              Duration
              <div className="av-input-icon">
                <select
                  aria-label="Duration"
                  value={custom ? "custom" : duration}
                  onChange={(e) => {
                    setCustom(e.target.value === "custom");
                    if (e.target.value !== "custom") setDuration(+e.target.value);
                    else if (badDuration) setDuration(30);
                  }}
                >
                  {[
                    ...new Set([
                      15,
                      20,
                      25,
                      30,
                      45,
                      60,
                      75,
                      90,
                      120,
                      ...(custom ? [] : [duration]),
                    ]),
                  ]
                    .sort((a, b) => a - b)
                    .map((v) => (
                      <option key={v} value={v}>
                        {v} minutes
                      </option>
                    ))}
                  <option value="custom">Custom duration</option>
                </select>
              </div>
            </label>
            {custom && (
              <label>
                Duration in minutes
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={duration || ""}
                  onChange={(e) => setDuration(Number(e.target.value))}
                />
              </label>
            )}
            <button
              className="av-details-switch av-narrow-control quiet"
              type="button"
              aria-expanded={details}
              aria-controls="av-invitation-details"
              aria-label={"Organizer and location, " + detailsLabel}
              onClick={() => showDetails(!details)}
            >
              <span>{detailsLabel}</span>
              <ChevronDown />
            </button>
            <div id="av-invitation-details" className="av-invitation-details" data-open={details}>
              <label>
                Organizer
                <input
                  placeholder="Your name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <PlaceInput
                compact
                value={place}
                locations={locations}
                hidden={hidden}
                change={(value, options) => {
                  setPlace(value);
                  setLocations(options);
                }}
              />
            </div>
            <Zone value={zone} choose={changeZone} />
            {travel && (
              <div className="av-travel-hint">
                <small>Travel hours · {travel.timeZone.replaceAll("_", " ")}</small>
                {travel.timeZone !== zone && (
                  <button type="button" onClick={() => changeZone(travel.timeZone)}>
                    Use destination time
                  </button>
                )}
              </div>
            )}
            <Toggle label="Hold these times" checked={holding} onChange={hold} />
            <div className="av-pick-mode">
              <button
                type="button"
                className="av-find-times"
                aria-haspopup="dialog"
                disabled={pending || badDuration || badSpacing || outdated || chosen.length >= 3}
                onClick={() => find(true)}
              >
                <CalendarSearch />
                Find times
              </button>
              <button
                type="button"
                aria-haspopup="dialog"
                disabled={pending || badDuration || badSpacing || outdated}
                onClick={() => showWeek({ date: day })}
              >
                <CalendarRange />
                Week view
              </button>
            </div>
            <details>
              <summary>
                More options <ChevronDown />
              </summary>
              <div className="av-stack">
                <DescriptionField
                  value={{ description, descriptionBlocks }}
                  change={(next) => {
                    setDescription(next.description);
                    setDescriptionBlocks(next.descriptionBlocks);
                  }}
                />
                <ExpiryPicker
                  value={expiry}
                  choose={setExpiry}
                  zone={zone}
                  now={now}
                  limit={cutoff}
                  h24={h24}
                />
                <details>
                  <summary>
                    Notice and buffers <ChevronDown />
                  </summary>
                  <div className="av-stack">
                    <MeetingSpacing value={spacing} change={setSpacing} />
                  </div>
                </details>
                <Toggle label="Require approval" checked={confirm} onChange={setConfirm} />
                <Toggle
                  label="Allow extra guests"
                  checked={form.allowGuests}
                  onChange={(allowGuests) =>
                    setForm({
                      ...form,
                      allowGuests,
                      systemFields: form.systemFields?.map((q) =>
                        q.field === "guests" ? { ...q, hidden: !allowGuests, required: false } : q,
                      ),
                    })
                  }
                />
                <InviteQuestions value={form} change={setForm} />
                <Toggle
                  label="Hide location until confirmed"
                  checked={hidden}
                  onChange={setHidden}
                />
              </div>
            </details>
          </section>
          <Month
            date={day}
            month={month}
            zone={zone}
            weekStart={data.profile.weekStart}
            min={earliest}
            max={latest}
            enabled={(d) => d >= earliest && d <= latest}
            marked={(d) => chosen.some((t) => dateIn(t, zone) === d)}
            move={(m) => {
              move(m);
              setDay(m < today(zone) ? today(zone) : m);
              setExtra("");
              setError("");
            }}
            pick={(d) => {
              setDay(d);
              jump("times");
              setExtra("");
              setError("");
            }}
          />
          <section className="av-time-list" aria-label="Time options">
            <div className="av-row">
              <h2 aria-live="polite">{dayLabel(day)}</h2>
              <button
                type="button"
                className="av-narrow-control av-change-day quiet"
                aria-label={"Change date, " + dayLabel(day) + ", " + day.slice(0, 4)}
                onClick={() => jump("calendar")}
              >
                <CalendarDays />
                {dayLabel(day)}
                <ChevronDown />
              </button>
              <TimeFormat h24={h24} set={format} />
            </div>
            <TimeGrid
              key={day}
              label={"Start time, " + dayLabel(day, "full")}
              busy={preview.checking}
            >
              {available.map((t) => {
                const selected = chosen.includes(iso(t));
                const check = preview.index.get(iso(t));
                const hint = explanation(check) || undefined;
                return (
                  <button
                    type="button"
                    key={t}
                    aria-pressed={selected}
                    title={hint}
                    aria-description={hint}
                    className={check?.available === false ? "av-unavailable" : undefined}
                    disabled={pending || (!selected && (chosen.length === 3 || !check?.available))}
                    onClick={() => toggle(t)}
                  >
                    {selected && <Check />}
                    {clock(t, zone, h24)}
                    {check?.available && !check.withinHours && (
                      <Moon className="av-out-hours" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </TimeGrid>
            {!badDuration && !badSpacing && !outdated && (
              <InviteConflicts {...preview} grid={available} h24={h24} zone={zone} />
            )}
            <form
              className="av-manual"
              onSubmit={(e) => {
                e.preventDefault();
                if (!customTimes.length)
                  setError("This local time doesn’t exist. Choose another time.");
                else if (customTimes.length === 1) addCustom(customTimes[0]!);
              }}
            >
              <input
                type="time"
                aria-label="Custom time"
                value={extra}
                onChange={(e) => {
                  setExtra(e.target.value);
                  setError("");
                }}
                required
              />
              <button
                className="av-icon"
                type="submit"
                disabled={
                  !extra ||
                  chosen.length >= 3 ||
                  preview.checking ||
                  pending ||
                  customTimes.length > 1
                }
                aria-label="Add custom time"
              >
                <Plus />
              </button>
            </form>
            {customTimes.length > 1 &&
              customTimes.map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={pending || preview.checking || chosen.length >= 3}
                  title={explanation(preview.index.get(iso(t))) || undefined}
                  onClick={() => {
                    addCustom(t);
                  }}
                >
                  {clock(t, zone, h24, true)}
                </button>
              ))}
          </section>
        </div>
        <footer className="av-choices" data-chosen={!!chosen.length} data-review={review}>
          {!!chosen.length && (
            <button
              className="quiet av-narrow-control av-view-times"
              type="button"
              aria-expanded={review}
              aria-controls="av-review-list"
              onClick={() => setReview(!review)}
            >
              <span aria-live="polite">{chosen.length} of 3 times</span>
              <ChevronDown />
            </button>
          )}
          <div className="av-choice-list" id="av-review-list">
            <h2>
              Selected times <span className="av-count">{chosen.length} / 3</span>
            </h2>
            <div className="av-actions" aria-live="polite">
              {chosen.length === 0 ? (
                <p>Choose a date and add a time to get started.</p>
              ) : (
                chosen.map((t) => (
                  <button
                    className={"av-chip" + (stale.includes(t) ? " danger" : "")}
                    title={explanation(preview.index.get(t)) || undefined}
                    disabled={pending}
                    type="button"
                    key={t}
                    onClick={() => toggle(Date.parse(t))}
                    aria-label={
                      "Remove " +
                      dayLabel(dateIn(t, zone), "compact") +
                      " " +
                      clock(t, zone, h24, true)
                    }
                  >
                    {dayLabel(dateIn(t, zone), "compact")} · {clock(t, zone, h24, true)}
                    <X />
                  </button>
                ))
              )}
            </div>
            {outside && !stale.length && (
              <small className="av-invite-hours">
                <Moon /> {chosen.length === 1 ? "This time falls" : "Some times fall"} outside your
                usual hours.
              </small>
            )}
          </div>
          <div className="av-choose-error">
            <ErrorLine>
              {outdated
                ? "This invitation changed in another window. Reload before editing."
                : error ||
                  (!title.trim()
                    ? "Enter a meeting title."
                    : !name.trim()
                      ? "Add your name in Organizer."
                      : "") ||
                  (badDuration
                    ? "Choose a duration of 1 to 1,440 minutes."
                    : badSpacing
                      ? "Use whole minutes for notice and buffers. Buffers can be up to a day and notice up to a year."
                      : stale.length
                        ? "Remove the highlighted times. " +
                          explanation(preview.index.get(stale[0]!)) +
                          "."
                        : expired
                          ? "Choose a new expiration time."
                          : "")}
            </ErrorLine>
          </div>
          {chosen.length > 0 && (
            <button
              type="button"
              className="av-see-guest quiet"
              disabled={invalid}
              aria-label="Preview invite"
              title="Preview invite"
              aria-haspopup="dialog"
              onClick={() => showGuest(true)}
            >
              <Eye />
              <span>Preview</span>
            </button>
          )}
          <button
            className="primary large av-save-invite"
            type="button"
            disabled={invalid}
            onClick={submit}
          >
            <Link2 />
            {pending ? "Saving…" : existing ? "Save changes" : "Create link"}
          </button>
        </footer>
      </div>
      {viewing && (
        <Suspense fallback={<p role="status">Opening preview…</p>}>
          <GuestPreview
            invitation={invitation}
            locked={existing?.lockTimeZoneToggleOnBookingPage ?? false}
            appearance={pageAppearance(data.profile)}
            avatarUrl={name.trim() === data.profile.name ? data.profile.avatarUrl : undefined}
            comparison={compare}
            close={() => showGuest(false)}
          />
        </Suspense>
      )}
      {week && (
        <Suspense fallback={<p role="status">Opening week…</p>}>
          <WeekPicker
            day={week.date}
            weekStart={data.profile.weekStart}
            {...{ zone, h24, duration, spacing, existing }}
            chosen={week.start ? [week.start] : chosen}
            close={() => showWeek(undefined)}
            apply={(starts) => {
              applyChoices([...starts]);
              showWeek(undefined);
            }}
          />
        </Suspense>
      )}
      {finder && (
        <Suspense fallback={<p role="status">Opening time finder…</p>}>
          <TimeFinder
            zone={zone}
            compare={compare}
            day={day}
            h24={h24}
            duration={duration}
            spacing={spacing}
            existing={existing}
            chosen={chosen}
            close={() => find(false)}
            add={(starts, comparison) => {
              applyChoices([...chosen, ...starts]);
              compareWith(comparison);
              find(false);
            }}
          />
        </Suspense>
      )}
      <p className="av-help">
        {holding
          ? "Once the link is open, Anveio reserves these times until your guest picks one, the invite expires or you pause it."
          : "Other Anveio links can book these times until your guest picks one."}{" "}
        Your options can fall outside your weekly hours.
      </p>
    </>
  );
}
