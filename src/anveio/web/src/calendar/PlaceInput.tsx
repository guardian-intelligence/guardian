import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, LockKeyhole, MapPin, Plus, Trash2 } from "lucide-react";
import { ErrorLine, Modal, Toggle } from "./ui";
import type { MeetingPlace } from "./model";
import { hostDetail, placesIssue, publicPlaces } from "./meetingPlaces";

type Kind = MeetingPlace["type"];
const kinds: Record<Kind, string> = {
  link: "Meeting link",
  address: "In person",
  phone: "Organizer phone",
  custom: "Custom place",
  attendeePhone: "Ask for a phone number",
  attendeeAddress: "Ask for an address",
  attendeeDefined: "Ask the guest to choose",
};
function option(type: Kind, detail = "", show = false, label = ""): MeetingPlace {
  const flags = { public: show, label };
  switch (type) {
    case "link":
      return { type, link: detail, ...flags };
    case "address":
      return { type, address: detail, ...flags };
    case "custom":
      return { type, location: detail, ...flags };
    case "phone":
      return { type, phone: detail, ...flags };
    default:
      return { type, label };
  }
}
type Props = {
  value: string;
  locations: MeetingPlace[];
  hidden: boolean;
  change: (value: string, locations: MeetingPlace[]) => void;
  compact?: boolean;
  simpleOnly?: boolean;
};
export function PlaceInput(props: Props) {
  const { value, locations, change, compact, simpleOnly } = props;
  const [open, set] = useState(false);
  const id = useId();
  const count = locations.length;
  return (
    <div className="av-place-input">
      {count ? (
        <>
          <span>Location</span>
          <button
            className="av-place-summary"
            id={id}
            type="button"
            aria-haspopup="dialog"
            onClick={() => set(true)}
          >
            <MapPin />
            <span>{count === 1 ? "1 location" : count + " locations"}</span>
            <ChevronDown />
          </button>
        </>
      ) : (
        <>
          <div className="av-row">
            <label htmlFor={id}>Location{compact && <small>Optional</small>}</label>
            {!simpleOnly && (
              <button
                className="quiet"
                aria-label="Location options"
                type="button"
                aria-haspopup="dialog"
                onClick={() => set(true)}
              >
                Options
              </button>
            )}
          </div>
          <input
            id={id}
            placeholder={compact ? "Address or meeting URL" : "Meeting URL, address, or phone"}
            maxLength={250}
            value={value}
            onChange={(event) => change(event.target.value, [])}
          />
        </>
      )}
      {open && <Options {...props} close={() => set(false)} />}
    </div>
  );
}

function Options({ value, locations, change, hidden, close }: Props & { close: () => void }) {
  const [draft, set] = useState<MeetingPlace[]>(() =>
    locations.length
      ? locations
      : [
          option(
            !value.trim() || value.trim().startsWith("https://") ? "link" : "custom",
            value.trim(),
            !!value.trim() && !hidden,
          ),
        ],
  );
  const [editing, edit] = useState(0);
  const [error, fail] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const preview = publicPlaces({ locations: draft, hideLocation: hidden });
  // Complete the focus change in the render that opens this row. A
  // deferred animation frame can steal focus from a subsequent keystroke.
  const focusTarget = useRef<"input" | "select" | null>(null);
  useLayoutEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    (list.current?.querySelector(target) ?? list.current?.querySelector("select"))?.focus();
  });
  function focus(index: number, target: "input" | "select" = "select") {
    focusTarget.current = target;
    edit(index);
  }
  function update(index: number, entry: MeetingPlace) {
    fail("");
    set(draft.map((p, i) => (index === i ? entry : p)));
  }
  function remove(index: number) {
    fail("");
    set(draft.filter((_, i) => i !== index));
    focus(Math.max(0, index - 1));
  }
  function save() {
    const clean = draft.map((p) =>
      option(p.type, hostDetail(p).trim(), "public" in p && p.public, p.label.trim()),
    );
    const error = placesIssue({ location: "", locations: clean, hideLocation: hidden });
    if (error) {
      fail(error);
      const row = clean.findIndex((p) =>
        placesIssue({ location: "", locations: [p], hideLocation: hidden }),
      );
      if (row >= 0) focus(row, "input");
      return;
    }
    change("", clean);
    close();
  }
  return (
    <Modal title="Location options" close={close}>
      <form
        className="av-stack av-locations"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p>Offer up to six ways to meet. Guests pick one when they book.</p>
        <div ref={list} className="av-place-list">
          {draft.map((p, i) => {
            const name = preview[i]!.label || kinds[p.type];
            const active = i === editing;
            const line = "Location " + (i + 1);
            return (
              <section key={i} className="av-place-entry">
                <div className="av-row">
                  <button
                    type="button"
                    className="quiet av-place-row"
                    aria-expanded={active}
                    onClick={() => (active ? edit(-1) : focus(i))}
                  >
                    <span>{i + 1}</span>
                    <strong>{name}</strong>
                    <ChevronDown />
                  </button>
                  <button
                    type="button"
                    className="av-icon quiet"
                    aria-label={"Remove location " + (i + 1)}
                    onClick={() => remove(i)}
                  >
                    <Trash2 />
                  </button>
                </div>
                {active && (
                  <div className="av-stack av-place-fields">
                    <label>
                      {line} type
                      <select
                        value={p.type}
                        onChange={(e) => update(i, option(e.target.value as Kind))}
                      >
                        {Object.entries(kinds).map(([key, description]) => (
                          <option key={key} value={key}>
                            {description}
                          </option>
                        ))}
                      </select>
                    </label>
                    {"public" in p && (
                      <label>
                        {p.type === "address"
                          ? "Address"
                          : p.type === "link"
                            ? "Meeting URL"
                            : p.type === "phone"
                              ? "Phone number"
                              : "Place details"}
                        <input
                          value={hostDetail(p)}
                          maxLength={p.type === "phone" ? 40 : 250}
                          autoComplete="off"
                          type={p.type === "phone" ? "tel" : "text"}
                          placeholder={
                            p.type === "link"
                              ? "https://"
                              : p.type === "phone"
                                ? "+1 202 555 0100"
                                : undefined
                          }
                          onChange={(e) =>
                            update(i, option(p.type, e.target.value, p.public, p.label))
                          }
                        />
                      </label>
                    )}
                    <label>
                      Public label <small>Optional</small>
                      <input
                        value={p.label}
                        placeholder={p.type === "custom" ? "Studio" : "What the guest sees"}
                        maxLength={100}
                        onChange={(e) => update(i, { ...p, label: e.target.value })}
                      />
                    </label>
                    {"public" in p ? (
                      hidden || p.label.trim() ? (
                        <small className="av-line">
                          <LockKeyhole />{" "}
                          {p.label.trim()
                            ? "Only the label is shown before confirmation."
                            : "This link hides details until confirmation."}
                        </small>
                      ) : (
                        <Toggle
                          label="Show details before booking"
                          checked={p.public}
                          onChange={(show) => update(i, { ...p, public: show })}
                        />
                      )
                    ) : (
                      <small>The guest will enter this information on the booking form.</small>
                    )}
                  </div>
                )}
              </section>
            );
          })}
          {!draft.length && (
            <p>Apply to clear these choices and return to a single blank location.</p>
          )}
        </div>
        {draft.length < 6 && (
          <button
            type="button"
            onClick={() => {
              fail("");
              set([...draft, option("custom")]);
              focus(draft.length);
            }}
          >
            <Plus />
            Add location
          </button>
        )}
        <ErrorLine>{error}</ErrorLine>
        <div className="av-actions end">
          <button className="quiet" type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" type="submit">
            <Check />
            Apply locations
          </button>
        </div>
      </form>
    </Modal>
  );
}
