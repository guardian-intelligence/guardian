import { useState } from "react";
import { Pencil, ChevronRight } from "lucide-react";
import { ErrorLine, Modal, Segments, Toggle } from "./ui";
import { Fields, EmailRules, cleaned } from "./QuestionEditor";
import { defaultMap, validateDefaults } from "./defaultQuestions";
import {
  systemNames,
  systemSchema,
  type DefaultQuestion,
  type DefaultKey,
  type EventType,
} from "./model";
import { parse } from "./errors";

export type FormSettings = Pick<EventType, "bookingFields" | "allowGuests" | "systemFields">;
type Props = { value: FormSettings; change: (next: FormSettings) => void; seated?: boolean };
const labels: Record<DefaultKey, string> = {
  name: "Name",
  email: "Email address",
  attendeePhoneNumber: "Phone number",
  location: "Location",
  title: "Meeting topic",
  notes: "Additional notes",
  guests: "Guests",
  rescheduleReason: "Reason for rescheduling",
};
export function BookingQuestions({ value, change, seated = false }: Props) {
  const { systemFields, allowGuests, bookingFields } = value;
  const fields = defaultMap(value);
  const [row, select] = useState<DefaultQuestion>();
  const [error, setError] = useState("");
  function close() {
    select(undefined);
    setError("");
  }
  function apply(changes: DefaultQuestion[]) {
    const without = (systemFields ?? []).filter((f) => !changes.some((c) => c.field === f.field));
    const guests = changes.find((f) => f.field === "guests");
    const next = {
      bookingFields,
      systemFields: [...without, ...changes],
      allowGuests: guests ? !guests.hidden : allowGuests,
    };
    try {
      validateDefaults(next);
      change(next);
      close();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function save() {
    if (!row) return;
    try {
      apply([
        parse(systemSchema, {
          ...row,
          excludeEmails: cleaned(row.excludeEmails),
          requireEmails: cleaned(row.requireEmails),
        }),
      ]);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const patch = (p: Partial<DefaultQuestion>) => select({ ...row!, ...p });
  const phone = !!fields.attendeePhoneNumber.required;
  const mail = !!fields.email.required;
  function mode(v: "email" | "phone" | "both") {
    apply([
      { ...fields.email, hidden: v === "phone", required: v !== "phone" },
      { ...fields.attendeePhoneNumber, required: v !== "email", hidden: v === "email" },
    ]);
  }
  return (
    <div className="av-stack">
      <div className="av-row">
        <h3>Confirmation</h3>
        <Segments
          label="Required contact"
          values={[
            ["email", "Email"],
            ["phone", "Phone"],
            ["both", "Both"],
          ]}
          value={phone ? (mail ? "both" : "phone") : "email"}
          choose={mode}
        />
      </div>
      <small>
        Collect contact details with the booking. No email or text message will be sent.
      </small>
      <h3>Booking questions</h3>
      <section className="av-rows av-defaults">
        {systemNames.map((key) => {
          const field = fields[key];
          const disabled = key === "guests" && seated;
          const status =
            key === "location"
              ? "Meeting location"
              : key === "name"
                ? field.variant === "splitName"
                  ? "First and last"
                  : "Required"
                : disabled || field.hidden
                  ? "Hidden"
                  : field.required
                    ? "Required"
                    : "Optional";
          return (
            <button
              type="button"
              key={key}
              className="av-item"
              onClick={() => select(field)}
              disabled={disabled}
            >
              <div>
                <strong>
                  <span className="av-visually-hidden">Edit </span>
                  {key === "name" && field.variant === "splitName"
                    ? [
                        field.firstNameLabel || "First name",
                        field.lastNameLabel || "Last name",
                      ].join(" · ")
                    : field.label}
                </strong>
                {disabled && <small>Each person books a seat separately.</small>}
              </div>
              <span className="av-line">
                <small>{status}</small>
                <Pencil />
              </span>
            </button>
          );
        })}
      </section>
      {!row && <ErrorLine>{error}</ErrorLine>}
      <Fields
        defaults
        title="Custom questions"
        hint=""
        rows={bookingFields}
        change={(items) => change({ systemFields, allowGuests, bookingFields: items })}
      />
      {row && (
        <Modal title={"Edit " + labels[row.field]} close={close}>
          <div className="av-stack">
            {row.field === "name" && (
              <label>
                Name format
                <select
                  value={row.variant}
                  onChange={(e) =>
                    patch({ variant: e.target.value === "splitName" ? "splitName" : "fullName" })
                  }
                >
                  <option value="fullName">Full name</option>
                  <option value="splitName">First and last name</option>
                </select>
              </label>
            )}
            {row.field === "name" && row.variant === "splitName" ? (
              <>
                <label>
                  First name label
                  <input
                    maxLength={200}
                    value={row.firstNameLabel ?? "First name"}
                    onChange={(e) => patch({ firstNameLabel: e.target.value })}
                  />
                </label>
                <label>
                  First name placeholder
                  <input
                    maxLength={250}
                    value={row.firstNamePlaceholder ?? ""}
                    onChange={(e) => patch({ firstNamePlaceholder: e.target.value })}
                  />
                </label>
                <label>
                  Last name label
                  <input
                    maxLength={200}
                    value={row.lastNameLabel ?? "Last name"}
                    onChange={(e) => patch({ lastNameLabel: e.target.value })}
                  />
                </label>
                <label>
                  Last name placeholder
                  <input
                    maxLength={250}
                    value={row.lastNamePlaceholder ?? ""}
                    onChange={(e) => patch({ lastNamePlaceholder: e.target.value })}
                  />
                </label>
                <Toggle
                  label="Require last name"
                  checked={!!row.lastNameRequired}
                  onChange={(lastNameRequired) => patch({ lastNameRequired })}
                />
              </>
            ) : (
              <>
                <label>
                  Label
                  <input
                    maxLength={200}
                    value={row.label ?? ""}
                    onChange={(e) => patch({ label: e.target.value })}
                  />
                </label>
                {row.field !== "location" && (
                  <label>
                    Placeholder
                    <input
                      maxLength={250}
                      value={row.placeholder ?? ""}
                      onChange={(e) => patch({ placeholder: e.target.value })}
                    />
                  </label>
                )}
              </>
            )}
            {row.field !== "name" && row.field !== "location" && (
              <label>
                Visibility
                <select
                  value={row.hidden ? "hidden" : row.required ? "required" : "optional"}
                  onChange={(e) =>
                    patch({
                      hidden: e.target.value === "hidden",
                      required: e.target.value === "required",
                    })
                  }
                >
                  <option value="required">Required</option>
                  <option value="optional">Optional</option>
                  <option value="hidden">Hidden</option>
                </select>
              </label>
            )}
            <label>
              Identifier
              <input readOnly value={row.field} />
            </label>
            {row.field !== "location" && (
              <Toggle
                label="Disable input when prefilled"
                checked={!!row.disableOnPrefill}
                onChange={(disableOnPrefill) => patch({ disableOnPrefill })}
              />
            )}
            {row.field === "email" && <EmailRules q={row} change={patch} />}
            <ErrorLine>{error}</ErrorLine>
            <div className="av-actions end">
              <button type="button" className="quiet" onClick={close}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={save}>
                Apply changes
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
export function InviteQuestions({ value, change }: Props) {
  const [open, show] = useState(false);
  return (
    <>
      <button type="button" onClick={() => show(true)}>
        Booking form
        <ChevronRight />
      </button>
      {open && (
        <Modal title="Booking form" close={() => show(false)} wide>
          <BookingQuestions value={value} change={change} />
          <div className="av-actions end">
            <button type="button" className="primary" onClick={() => show(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
