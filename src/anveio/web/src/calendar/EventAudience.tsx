import { useState } from "react";
import { Mail, MailOpen, ListChecks, Trash2 } from "lucide-react";
import type { Contact, ContactTag } from "./contacts";
import type { Gathering } from "./eventModel";
import type { InvitationDraft, InvitationPreview, PhoneChannel } from "./audienceModel";
import { manage, useData, useTask } from "./client";
import { CopyButton, ErrorLine, Modal, Segments } from "./ui";
import { EventMessages } from "./EventMessages";

type AudienceProps = { event: Gathering; close: () => void };
function PickList({
  heading,
  choices,
  value,
  choose,
}: {
  heading: string;
  choices: { id: string; name: string }[];
  value: string[];
  choose: (ids: string[]) => void;
}) {
  if (!choices.length) return null;
  return (
    <details className="av-subgroup">
      <summary>
        {heading}
        {value.length > 0 ? " · " + value.length : ""}
      </summary>
      <div className="av-audience-list">
        {choices.map((x) => (
          <label key={x.id} className="av-check">
            <input
              type="checkbox"
              checked={value.includes(x.id)}
              onChange={(ev) =>
                choose(ev.target.checked ? [...value, x.id] : value.filter((id) => id !== x.id))
              }
            />
            {x.name}
          </label>
        ))}
      </div>
    </details>
  );
}
function DraftInvitations({ event: e, close }: AudienceProps) {
  const path = "events/" + e.id + "/invitations";
  const rows = useData<InvitationDraft[]>(path, true);
  const tags = useData<ContactTag[]>("contacts/tags", true);
  const contacts = useData<Contact[]>("contacts?limit=250", true);
  const others = useData<Gathering[]>("events", true);
  const [source, pick] = useState<"email" | "phone" | "saved">(
    e.state === "cancelled" ? "saved" : "email",
  );
  const [addresses, enter] = useState(""),
    [hostNote, note] = useState("");
  const [contactIds, selectContacts] = useState<string[]>([]),
    [contactTagIds, selectTags] = useState<string[]>([]),
    [pastEventUuids, selectOthers] = useState<string[]>([]);
  const [contactId, choose] = useState(""),
    [channel, via] = useState<PhoneChannel>("LINK");
  const [preview, show] = useState<InvitationPreview>();
  const [phoneLink, link] = useState("");
  const task = useTask();
  const phone = contacts.data?.filter((c) => c.phone) ?? [];
  const submit = () =>
    task.run(async () => {
      if (source === "phone") {
        const res = await manage<{ inviteUrl: string }>(path + "/phone", { contactId, channel });
        link(res.inviteUrl);
        rows.refresh();
        return;
      }
      const input = {
        emails: addresses.split(/[,;\s]+/).filter(Boolean),
        hostNote,
        contactIds,
        contactTagIds,
        pastEventUuids,
      };
      const result = await manage<InvitationPreview>(
        path + (preview ? "" : "?preview=true"),
        input,
      );
      if (preview) {
        show(undefined);
        enter("");
        note("");
        selectContacts([]);
        selectTags([]);
        selectOthers([]);
        rows.refresh();
        pick("saved");
      } else show(result);
    });
  return (
    <Modal title="Invitation drafts" close={close}>
      <div className="av-stack">
        <div>
          <strong>{e.title}</strong>
          <p>Private planning only. No invitations will be sent.</p>
        </div>
        {e.state === "published" && !preview && (
          <Segments
            label="Draft type"
            values={[
              ["email", "Email"],
              ["phone", "Phone"],
              ["saved", "Saved"],
            ]}
            value={source}
            choose={(v) => {
              task.setError("");
              pick(v);
            }}
          />
        )}
        <ErrorLine>
          {task.error || rows.error || contacts.error || tags.error || others.error}
        </ErrorLine>
        {source === "saved" ? (
          <>
            {!rows.data?.length && <p>No invitation drafts yet.</p>}
            {rows.data?.map((row) => (
              <div className="av-row av-wrap av-subgroup" key={row.id}>
                <div>
                  <strong>
                    {row.channel === "EMAIL"
                      ? row.email
                      : contacts.data?.find((x) => x.id === row.contactId)?.name || "Phone contact"}
                  </strong>
                  <p>{row.channel === "EMAIL" ? "Email" : row.channel} · Draft</p>
                  {row.hostNote && <small>{row.hostNote}</small>}
                </div>
                <button
                  aria-label={"Remove " + (row.channel === "EMAIL" ? row.email : "phone draft")}
                  disabled={task.pending}
                  onClick={() =>
                    void task.run(async () => {
                      await manage(path + "/" + row.id, {}, "DELETE");
                      rows.refresh();
                    })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <div className="av-actions end">
              <button onClick={close}>Done</button>
            </div>
          </>
        ) : source === "phone" ? (
          <form
            className="av-stack"
            onSubmit={(ev) => {
              ev.preventDefault();
              void submit();
            }}
          >
            {!phone.length ? (
              <p>Save a contact with a phone number in Contacts first.</p>
            ) : (
              <>
                <label>
                  Phone contact
                  <select
                    required
                    value={contactId}
                    onChange={(ev) => {
                      choose(ev.target.value);
                      link("");
                    }}
                  >
                    <option value="">Select a person</option>
                    {phone.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name || c.email || c.phone}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Share by
                  <select
                    value={channel}
                    onChange={(ev) => {
                      via(ev.target.value as PhoneChannel);
                      link("");
                    }}
                  >
                    <option value="LINK">Link</option>
                    <option value="SMS">SMS</option>
                    <option value="WHATSAPP">WhatsApp</option>
                  </select>
                </label>
                <p>
                  Saves a draft and gives you the public event link. The link has no contact
                  details.
                </p>
                {phoneLink ? (
                  <div className="av-stack">
                    <p>{phoneLink}</p>
                    <CopyButton text={phoneLink} label="Copy public URL" />
                  </div>
                ) : (
                  <button className="primary" disabled={task.pending || !contactId}>
                    Save phone draft
                  </button>
                )}
              </>
            )}
          </form>
        ) : (
          <form
            className="av-stack"
            onSubmit={(ev) => {
              ev.preventDefault();
              void submit();
            }}
          >
            {preview ? (
              <>
                <h3>
                  {preview.draftCount} new {preview.draftCount === 1 ? "draft" : "drafts"}
                </h3>
                {hostNote && <p>{hostNote}</p>}
                <div className="av-audience-list">
                  {preview.outcomes.map((x, i) => (
                    <div className="av-row av-wrap" key={i}>
                      <span>{x.email}</span>
                      <small>
                        {x.reason === "already-invited"
                          ? "Already saved"
                          : x.reason.replaceAll("-", " ")}
                      </small>
                    </div>
                  ))}
                </div>
                {!!preview.skippedNoEmail && (
                  <p>
                    {preview.skippedNoEmail} skipped without an email. Use Phone for those contacts.
                  </p>
                )}
                <div className="av-actions end">
                  <button type="button" onClick={() => show(undefined)}>
                    Back
                  </button>
                  <button className="primary" disabled={!preview.draftCount || task.pending}>
                    Save drafts
                  </button>
                </div>
              </>
            ) : (
              <>
                <label>
                  Guest emails
                  <textarea
                    rows={3}
                    placeholder="alex@example.test, jade@example.test"
                    value={addresses}
                    onChange={(ev) => enter(ev.target.value)}
                  />
                </label>
                <PickList
                  heading="Saved contacts"
                  choices={(contacts.data ?? []).map((c) => ({
                    id: c.id,
                    name: [c.name, c.email ?? "Phone only"].filter(Boolean).join(" · "),
                  }))}
                  value={contactIds}
                  choose={selectContacts}
                />
                <PickList
                  heading="Contact tags"
                  choices={tags.data ?? []}
                  value={contactTagIds}
                  choose={selectTags}
                />
                <PickList
                  heading="Guests from other events"
                  choices={(others.data ?? [])
                    .filter((x) => x.id !== e.id && x.state !== "draft")
                    .map((x) => ({ id: x.id, name: x.title }))}
                  value={pastEventUuids}
                  choose={selectOthers}
                />
                <label>
                  Host note
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={hostNote}
                    onChange={(ev) => note(ev.target.value)}
                  />
                </label>
                <div className="av-row av-wrap">
                  <small>Up to 200 people</small>
                  <button className="primary" disabled={task.pending}>
                    Review recipients
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </Modal>
  );
}

export function EventAudience({ event }: { event: Gathering }) {
  const [dialog, show] = useState<"drafts" | "message" | "list">();
  const close = () => show(undefined);
  return (
    <div className="av-actions">
      <button onClick={() => show("drafts")}>
        <Mail />
        Invitation drafts
      </button>
      {event.state === "published" && (
        <button onClick={() => show("message")}>
          <MailOpen />
          Message guests
        </button>
      )}
      <button onClick={() => show("list")}>
        <ListChecks />
        Message history
      </button>
      {dialog === "drafts" ? (
        <DraftInvitations event={event} close={close} />
      ) : (
        dialog && <EventMessages event={event} history={dialog === "list"} close={close} />
      )}
    </div>
  );
}
