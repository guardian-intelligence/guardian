import { useState } from "react";
import { Search, X } from "lucide-react";
import { absolute, useData } from "./client";
import type { Contact, ContactTag } from "./contacts";
import { bookingPath, type Booking } from "./model";
import { endOf, MINUTE, rangeLabel } from "./time";
import { deadlineLabel } from "./deadline";
import { CopyButton, ErrorLine, OpenLink } from "./ui";

export function AddGuests({
  b,
  pending,
  back,
  add,
}: {
  b: Booking;
  pending: boolean;
  back: () => void;
  add: (body: unknown) => void;
}) {
  const [addresses, type] = useState("");
  const [search, find] = useState("");
  const [tags, selectTags] = useState<ContactTag[]>([]);
  const [contacts, select] = useState<Contact[]>([]);
  const options = useData<Contact[]>(
    "contacts?limit=20&search=" + encodeURIComponent(search),
    true,
  );
  const groups = useData<ContactTag[]>("contacts/tags", true);
  const existing = new Set([b.attendee.email, ...b.guests]);
  const choices = options.data?.filter(
    (c) => c.email && !existing.has(c.email) && !contacts.some((v) => v.id === c.id),
  );
  const guests = addresses.split(/[\s,;]+/).filter(Boolean);
  const remaining = 30 - b.guests.length;
  return (
    <form
      className="av-stack av-subgroup"
      onSubmit={(ev) => {
        ev.preventDefault();
        add({
          guests,
          ...(contacts.length ? { contactIds: contacts.map((c) => c.id) } : {}),
          ...(tags.length ? { contactTagIds: tags.map((t) => t.id) } : {}),
        });
      }}
    >
      <label>
        Guest emails
        <textarea
          value={addresses}
          maxLength={3000}
          placeholder="Separate addresses with commas or new lines"
          onChange={(ev) => type(ev.target.value)}
        />
      </label>
      <div className="av-actions">
        {contacts.map((c) => (
          <button
            type="button"
            key={c.id}
            aria-label={"Remove " + c.email}
            onClick={() => select(contacts.filter((other) => other !== c))}
          >
            {c.email}
            <X />
          </button>
        ))}
        {tags.map((t) => (
          <button
            type="button"
            key={t.id}
            aria-label={"Remove group " + t.name}
            onClick={() => selectTags(tags.filter((other) => other !== t))}
          >
            {t.name}
            <X />
          </button>
        ))}
      </div>
      {!!groups.data?.length && (
        <label>
          Contacts by tag
          <select
            value=""
            onChange={(ev) => {
              const selected = groups.data?.find((t) => t.id === ev.target.value);
              if (selected) selectTags([...tags, selected]);
            }}
          >
            <option value="">Include everyone with a tag…</option>
            {groups.data
              .filter((t) => !tags.some((v) => v.id === t.id))
              .map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {(!!search || !!choices?.length) && (
        <>
          <div className="av-search">
            <Search />
            <input
              type="search"
              aria-label="Search saved contacts"
              placeholder="Search saved contacts"
              value={search}
              onChange={(ev) => find(ev.target.value)}
            />
          </div>
          <div className="av-add-guests">
            {choices?.map((c) => (
              <button
                type="button"
                className="quiet"
                key={c.id}
                onClick={() => {
                  select([...contacts, c]);
                  find("");
                }}
              >
                {c.name} <small>{c.email}</small>
              </button>
            ))}
            {choices && !choices.length && <p>No matching contacts with an email.</p>}
          </div>
        </>
      )}
      <ErrorLine>{options.error || groups.error}</ErrorLine>
      <p>
        Add up to {Math.min(10, remaining)} new guests. The attendee will see their emails. No
        invitations will be sent.
      </p>
      <div className="av-actions end">
        <button type="button" onClick={back}>
          Back
        </button>
        <button
          type="submit"
          className="primary"
          disabled={pending || !(guests.length + contacts.length + tags.length)}
        >
          Save guests
        </button>
      </div>
    </form>
  );
}

export function ChangePending({
  b,
  notice,
  withdraw,
  pending,
}: {
  b: Booking;
  notice: number;
  withdraw: () => void;
  pending: boolean;
}) {
  const change = b.changeRequest!;
  const remaining = b.replacementOptions?.filter(
    (t) => Date.parse(t) > Date.now() + notice * MINUTE,
  );
  const path = bookingPath(b.receiptId);
  const deadline = deadlineLabel(change.expiresAt, b.attendee.timeZone);
  const message = [
    "Hi " + b.attendee.name + ",",
    "",
    "I need to reschedule " +
      b.title +
      " (" +
      rangeLabel(b.start, b.end, b.attendee.timeZone) +
      "). The original time is cancelled.",
    change.reason,
    "",
    ...(remaining?.length
      ? [
          "Options in " + b.attendee.timeZone,
          ...remaining.map(
            (t) => "• " + rangeLabel(t, endOf(t, b.lengthInMinutes), b.attendee.timeZone),
          ),
          "",
        ]
      : []),
    "Please choose another time before " + deadline + " using your private booking link.",
    absolute(path),
  ].join("\n");
  return (
    <div className="av-stack av-subgroup">
      <strong>Waiting for a new time</strong>
      <p>
        The original time was released. No email was sent. Share this private message only with{" "}
        {b.attendee.name}.
      </p>
      <textarea
        aria-label="Reschedule message"
        value={message}
        readOnly
        rows={6}
        onFocus={(ev) => ev.currentTarget.select()}
      />
      <small>The request expires {deadline}.</small>
      <div className="av-actions">
        <CopyButton text={message} label="Copy message" />
        <OpenLink label="Guest view" href={path} />
        <button className="danger quiet" disabled={pending} onClick={withdraw}>
          Withdraw request
        </button>
      </div>
    </div>
  );
}

export function Attendance({
  b,
  save,
  pending,
}: {
  b: Booking;
  save: (body: unknown) => void;
  pending: boolean;
}) {
  const [host, markHost] = useState(!!b.hostAbsent);
  const [absent, mark] = useState([
    ...(b.absentGuests ?? []),
    ...(b.absent ? [b.attendee.email] : []),
  ]);
  const all = [b.attendee.email, ...b.guests];
  return (
    <details className="av-subgroup" open={!!(b.absent || b.hostAbsent || b.absentGuests?.length)}>
      <summary>
        Attendance · {(b.absent ? 1 : 0) + (b.hostAbsent ? 1 : 0) + (b.absentGuests?.length ?? 0)}{" "}
        absent
      </summary>
      <div className="av-stack">
        <p>
          Check everyone who missed the meeting.
          {b.sessionUid ? " Host attendance applies to every confirmed seat." : ""}
        </p>
        <label className="av-check">
          <input type="checkbox" checked={host} onChange={(e) => markHost(e.target.checked)} />
          Host · {b.hostNames.join(", ")}
        </label>
        {all.map((email) => (
          <label className="av-check" key={email}>
            <input
              type="checkbox"
              checked={absent.includes(email)}
              onChange={(e) =>
                mark(e.target.checked ? [...absent, email] : absent.filter((x) => x !== email))
              }
            />
            {email || b.attendee.phoneNumber || b.attendee.name}
          </label>
        ))}
        <button
          className="start"
          disabled={pending}
          onClick={() =>
            save({
              host,
              ...(!b.attendee.email ? { absent: absent.includes("") } : {}),
              ...(all.some(Boolean)
                ? {
                    attendees: all
                      .filter(Boolean)
                      .map((email) => ({ email, absent: absent.includes(email) })),
                  }
                : {}),
            })
          }
        >
          Save attendance
        </button>
      </div>
    </details>
  );
}
