import { useState } from "react";
import { LocationChoices, useLocationChoice } from "./LocationChoices";
import { Plus, UserPlus, X } from "lucide-react";
import * as v from "valibot";
import { email as emailSchema, type Listing } from "./model";
import { usePrefill } from "./embedding";
import { getPrefills } from "./formPrefill";
import { QuestionInputs } from "./QuestionsUI";
import { Segments } from "./ui";
import { visitorMap, internationalPhone } from "./defaultQuestions";
import type { Handoff } from "./routingModel";

export function useGuestFields(
  info: Pick<Listing, "systemFields" | "bookingFields" | "allowGuests" | "locationOptions"> & {
    version?: number | string;
  },
  zone: string,
  existing: boolean,
  handoff?: Handoff,
  context: boolean | "organizer" = false,
  skipPrefill = false,
) {
  const manual = !!context;
  const rows = visitorMap(info);
  const meeting = useLocationChoice(
    existing ? undefined : info.locationOptions,
    typeof info.version === "number" ? info.version : undefined,
  );
  const note = existing ? rows.rescheduleReason : rows.notes;
  const split = rows.name.variant === "splitName";
  const [prefill] = useState(() =>
    getPrefills(
      info.bookingFields,
      new URLSearchParams(manual || skipPrefill ? "" : location.search),
    ),
  );
  const [name, setName] = useState(handoff?.name ?? prefill.name);
  const [first, setFirst] = useState<string>();
  const [last, setLast] = useState<string>();
  const [email, setEmail] = useState(handoff?.email ?? prefill.email);
  const [phone, setPhone] = useState(prefill.phone);
  const [title, setTitle] = useState(prefill.title);
  const [notes, setNotes] = useState(existing ? prefill.reason : prefill.notes);
  const [guests, setGuests] = useState<string[]>(
    prefill.guests.length ? prefill.guests : rows.guests.required ? [""] : [],
  );
  const [bulk, setBulk] = useState(false);
  const [answers, setAnswers] = useState(prefill.answers);
  const [locks, setLocks] = useState(prefill.locked);
  const [ignore, reset] = useState(false);
  usePrefill(setName, setEmail, !manual && !skipPrefill);
  const [f, ...rest] = name.split(/\s+/);
  const given = first ?? f ?? "";
  const family = last ?? rest.join(" ");
  const guestsList = guests
    .flatMap((g) => g.split(/[,;\s]+/))
    .map((g) => g.trim())
    .filter(Boolean);
  const locked = {
    name: !!(
      !ignore &&
      rows.name.disableOnPrefill &&
      prefill.name &&
      !handoff?.name &&
      (!split || !rows.name.lastNameRequired || family)
    ),
    email: !!(
      !ignore &&
      rows.email.disableOnPrefill &&
      !handoff?.email &&
      v.is(emailSchema, prefill.email)
    ),
    phone: !!(
      !ignore &&
      rows.attendeePhoneNumber.disableOnPrefill &&
      internationalPhone(prefill.phone)
    ),
    notes: !!(
      !ignore &&
      note.disableOnPrefill &&
      (existing ? prefill.reason : prefill.notes).trim()
    ),
    title: !!(!ignore && rows.title.disableOnPrefill && prefill.title),
    guests: !!(
      !ignore &&
      rows.guests.disableOnPrefill &&
      prefill.guests.length &&
      prefill.guests.every((a) => v.is(emailSchema, a))
    ),
  };
  const payload = {
    ...(meeting.answer ? { location: meeting.answer } : {}),
    attendee: {
      name: split ? (given.trim() + " " + family.trim()).trim() : name,
      ...(!rows.email.hidden && email ? { email } : {}),
      ...(!rows.attendeePhoneNumber.hidden && phone ? { phoneNumber: phone } : {}),
      timeZone: zone,
    },
    ...(!rows.title.hidden && title ? { title } : {}),
    notes: note.hidden ? "" : notes,
    guests: rows.guests.hidden ? [] : guestsList,
    bookingFieldsResponses: answers,
  };
  function clear() {
    setName("");
    setFirst("");
    setLast("");
    setPhone("");
    setEmail("");
    setTitle("");
    setNotes("");
    setGuests(rows.guests.required ? [""] : []);
    setLocks(new Set());
    setAnswers({});
    meeting.choose();
    setBulk(false);
    reset(true);
  }
  return {
    forGuest: context === "organizer",
    rows,
    meeting,
    note,
    manual,
    existing,
    split,
    given,
    family,
    setFirst,
    setLast,
    name,
    setName,
    email,
    setEmail,
    phone,
    setPhone,
    title,
    setTitle,
    notes,
    setNotes,
    guests,
    setGuests,
    guestsList,
    locked,
    fields: info.bookingFields,
    bulk,
    setBulk,
    answers,
    setAnswers,
    locks,
    setLocks,
    payload,
    clear,
    hasAnswers: !!(
      meeting.filled ||
      name ||
      first ||
      last ||
      email ||
      phone ||
      title ||
      notes ||
      guestsList.length ||
      Object.keys(answers).length
    ),
    recovery: (!!locks.size || Object.values(locked).some(Boolean)) && (
      <button type="button" className="quiet" onClick={clear}>
        Clear prefilled answers
      </button>
    ),
  };
}
function Star({ required }: { required?: boolean | undefined }) {
  return required ? <span className="required"> *</span> : null;
}
export function GuestFields({
  form,
  children,
}: {
  form: ReturnType<typeof useGuestFields>;
  children?: React.ReactNode;
}) {
  const {
    rows,
    note,
    manual,
    existing,
    split,
    given,
    family,
    setFirst,
    setLast,
    name,
    setName,
    email,
    setEmail,
    phone,
    setPhone,
    title,
    setTitle,
    notes,
    setNotes,
    guests,
    setGuests,
    guestsList,
    locked,
    fields,
    bulk,
    setBulk,
    answers,
    setAnswers,
    locks,
    setLocks,
  } = form;
  return (
    <>
      {!existing && (
        <>
          {split ? (
            <div className="av-row">
              <label>
                {rows.name.firstNameLabel || "First name"}
                <Star required />
                <input
                  required
                  autoComplete={manual ? "off" : "given-name"}
                  autoFocus
                  disabled={locked.name}
                  value={given}
                  placeholder={rows.name.firstNamePlaceholder}
                  maxLength={80}
                  onChange={(e) => setFirst(e.target.value)}
                />
              </label>
              <label>
                {rows.name.lastNameLabel || "Last name"}
                <Star required={rows.name.lastNameRequired} />
                <input
                  autoComplete={manual ? "off" : "family-name"}
                  required={rows.name.lastNameRequired}
                  disabled={locked.name}
                  value={family}
                  placeholder={rows.name.lastNamePlaceholder}
                  maxLength={80}
                  onChange={(e) => setLast(e.target.value)}
                />
              </label>
            </div>
          ) : (
            <label>
              {form.forGuest && rows.name.label === "Your name" ? "Guest name" : rows.name.label}
              <Star required />
              <input
                required
                autoComplete={manual ? "off" : "name"}
                autoFocus
                disabled={locked.name}
                value={name}
                placeholder={rows.name.placeholder}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {!rows.email.hidden && (
            <label>
              {form.forGuest && rows.email.label === "Email address"
                ? "Guest email"
                : rows.email.label}
              <Star required={rows.email.required} />
              <input
                required={rows.email.required}
                type="email"
                autoComplete={manual ? "off" : "email"}
                disabled={locked.email}
                value={email}
                placeholder={rows.email.placeholder}
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {!rows.attendeePhoneNumber.hidden && (
            <label>
              {rows.attendeePhoneNumber.label}
              <Star required={rows.attendeePhoneNumber.required} />
              <input
                required={rows.attendeePhoneNumber.required}
                type="tel"
                autoComplete={manual ? "off" : "tel"}
                disabled={locked.phone}
                value={phone}
                maxLength={32}
                placeholder={rows.attendeePhoneNumber.placeholder || "+1 202 555 0100"}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>
          )}
          <LocationChoices
            field={form.meeting}
            label={rows.location.label ?? "Location"}
            preview={manual}
          />
          {!rows.title.hidden && (
            <label>
              {rows.title.label}
              <Star required={rows.title.required} />
              <input
                required={rows.title.required}
                disabled={locked.title}
                value={title}
                maxLength={240}
                placeholder={rows.title.placeholder}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          )}
          {children}
          <QuestionInputs
            fields={fields}
            answers={answers}
            locked={locks}
            setAnswers={(next) => {
              setLocks((prev) => new Set([...prev].filter((k) => Object.hasOwn(next, k))));
              setAnswers(next);
            }}
          />
        </>
      )}
      {!note.hidden && (
        <label>
          {note.label}
          <Star required={note.required} />
          <textarea
            rows={3}
            placeholder={note.placeholder || (!note.required ? "Optional" : "")}
            required={note.required}
            disabled={locked.notes}
            value={notes}
            maxLength={2000}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
      )}
      {!existing &&
        !rows.guests.hidden &&
        (guests.length === 0 ? (
          <button type="button" className="quiet start" onClick={() => setGuests([""])}>
            <UserPlus />
            {rows.guests.label === "Guests" ? "Add guests" : rows.guests.label}
          </button>
        ) : (
          <div className="av-stack">
            <div className="av-row">
              <strong>
                {rows.guests.label}
                <Star required={rows.guests.required} />
              </strong>
              {!locked.guests && (
                <Segments
                  label="Guest entry"
                  values={[
                    ["single", "One at a time"],
                    ["list", "Add a list"],
                  ]}
                  value={bulk ? "list" : "single"}
                  choose={(v) => {
                    setBulk(v === "list");
                    setGuests(
                      v === "list"
                        ? [guestsList.join(", ")]
                        : guestsList.length
                          ? guestsList
                          : [""],
                    );
                  }}
                />
              )}
            </div>
            {bulk ? (
              <textarea
                aria-label="Guest emails"
                required={rows.guests.required}
                placeholder={rows.guests.placeholder || "Comma-separated email addresses"}
                value={guests[0]}
                onChange={(e) => setGuests([e.target.value])}
              />
            ) : (
              guests.map((g, i) => (
                <div key={i} className="av-guest-email">
                  <input
                    type="email"
                    aria-label={"Guest " + (i + 1) + " email"}
                    required={!!rows.guests.required && i === 0 && !guestsList.length}
                    disabled={locked.guests}
                    placeholder={rows.guests.placeholder || "Guest email"}
                    value={g}
                    onChange={(e) =>
                      setGuests(guests.map((old, j) => (i === j ? e.target.value : old)))
                    }
                  />
                  <button
                    type="button"
                    className="av-icon quiet"
                    disabled={locked.guests || (!!rows.guests.required && guests.length === 1)}
                    aria-label={"Remove guest " + (i + 1)}
                    onClick={() => setGuests(guests.filter((_, j) => i !== j))}
                  >
                    <X />
                  </button>
                </div>
              ))
            )}
            {!bulk && !locked.guests && guests.length < 20 && (
              <button
                type="button"
                className="quiet start"
                onClick={() => setGuests([...guests, ""])}
              >
                <Plus />
                Add another
              </button>
            )}
          </div>
        ))}
    </>
  );
}
