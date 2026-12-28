import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import { BookUser, Plus, Search, Star, Tag, Trash2, X } from "lucide-react";
import { manage, useData, useTask } from "./client";
import type { Contact, ContactTag, Suggestion } from "./contacts";
import { prefix, type Booking, type ComposerSummary } from "./model";
import { rangeLabel } from "./time";
import { Avatar, ErrorLine, Loading, Modal, Segments, Title, Toggle } from "./ui";

type Draft = Partial<Contact>;
type Mode = "saved" | "suggestions" | "recently-met";
function EditContact({
  contact,
  tags,
  zone,
  close,
  refresh,
}: {
  contact: Draft;
  tags: ContactTag[];
  zone: string;
  close: () => void;
  refresh: () => void;
}) {
  const h24 = useOwner24HourTime();
  const [name, setName] = useState(contact.name ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [favorite, setFavorite] = useState(contact.isFavorite ?? false);
  const [note, setNote] = useState(contact.note ?? "");
  const [tagIds, setTags] = useState(contact.tagIds ?? []);
  const [deleting, remove] = useState(false);
  const path = contact.id ? "contacts/" + contact.id : "contacts";
  const history = useData<Pick<Booking, "uid" | "status" | "title" | "start" | "end">[]>(
    contact.id ? path + "/history" : "",
    true,
  );
  const task = useTask();
  return (
    <Modal title={contact.id ? "Contact details" : "New contact"} close={close}>
      <form
        className="av-fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          void task.run(async () => {
            await manage(
              path,
              {
                name,
                email: email.trim() || null,
                phone: phone.trim() || null,
                isFavorite: favorite,
                note: note || null,
                tagIds,
              },
              contact.id ? "PATCH" : "POST",
              contact.version,
            );
            refresh();
            close();
          });
        }}
      >
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required={!phone}
          />
        </label>
        <label>
          Phone
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            maxLength={32}
            required={!email}
          />
        </label>
        <label>
          Private note
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
          />
        </label>
        <Toggle label="Favorite" checked={favorite} onChange={setFavorite} />
        {!!tags.length && (
          <div className="av-actions">
            {tags.map((t) => (
              <button
                type="button"
                key={t.id}
                aria-pressed={tagIds.includes(t.id)}
                className={tagIds.includes(t.id) ? "primary" : ""}
                onClick={() =>
                  setTags(
                    tagIds.includes(t.id) ? tagIds.filter((id) => id !== t.id) : [...tagIds, t.id],
                  )
                }
              >
                <Tag color={t.color} />
                {t.name}
              </button>
            ))}
          </div>
        )}
        {contact.id && (
          <>
            <h3>Meeting history</h3>
            <ErrorLine>{history.error}</ErrorLine>
            {history.data?.length === 0 && <p>No meetings with this contact.</p>}
            {history.data?.map((row) => (
              <a key={row.uid} href={prefix + "/bookings?uid=" + row.uid}>
                <strong>{row.title}</strong> · {row.status}
                <p>{rangeLabel(row.start, row.end, zone, h24)}</p>
              </a>
            ))}
          </>
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-row">
          {contact.id && (
            <button
              className="danger"
              type="button"
              disabled={task.pending}
              onClick={() =>
                deleting
                  ? task.run(async () => {
                      await manage(path, {}, "DELETE", contact.version);
                      refresh();
                      close();
                    })
                  : remove(true)
              }
            >
              <Trash2 />
              {deleting ? "Confirm deletion" : "Delete"}
            </button>
          )}
          <button className="primary" disabled={task.pending}>
            Save contact
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ContactsPage({ data }: { data: Pick<ComposerSummary, "profile"> }) {
  const [mode, select] = useState<Mode>("saved");
  const [draft, edit] = useState<Draft>();
  const [text, search] = useState("");
  const [filter, filterBy] = useState("");
  const [tag, createTag] = useState(false);
  const [name, label] = useState("");
  const [color, setColor] = useState("#177c67");
  const tags = useData<ContactTag[]>("contacts/tags", true);
  const params = new URLSearchParams({
    limit: "250",
    search: text,
    ...(filter === "starred" ? { isFavorite: "true" } : filter ? { tagIds: filter } : {}),
  });
  const contacts = useData<Contact[]>("contacts?" + params, true);
  const suggestions = useData<Suggestion[]>(
    mode !== "saved" ? "contacts/" + mode + "?limit=250" : "",
    true,
  );
  const task = useTask();
  const refresh = () => {
    contacts.refresh();
    suggestions.refresh();
  };
  const rows =
    mode === "saved"
      ? contacts.data
      : suggestions.data?.filter((p) =>
          (p.name + " " + p.email).toLowerCase().includes(text.toLowerCase()),
        );
  return (
    <>
      <Title
        heading="Contacts"
        sub="Save people you meet, add private notes and find past bookings."
      >
        <button onClick={() => createTag(true)}>
          <Tag />
          New tag
        </button>
        <button className="primary" onClick={() => edit({})}>
          <Plus />
          New contact
        </button>
      </Title>
      <div className="av-stack">
        <div className="av-row av-wrap">
          <Segments<Mode>
            label="Contact list"
            value={mode}
            values={[
              ["saved", "Saved"],
              ["suggestions", "Suggested"],
              ["recently-met", "Recently met"],
            ]}
            choose={select}
          />
          <div className="av-actions">
            {mode === "saved" && (
              <select
                aria-label="Filter by tag"
                value={filter}
                onChange={(e) => filterBy(e.target.value)}
              >
                <option value="">Everyone</option>
                <option value="starred">Favorites</option>
                {tags.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            <div className="av-search">
              <Search />
              <input
                aria-label="Find contact"
                placeholder="Find a contact"
                value={text}
                onChange={(e) => search(e.target.value)}
              />
            </div>
          </div>
        </div>
        <ErrorLine>{contacts.error || suggestions.error || tags.error || task.error}</ErrorLine>
        {!rows && !contacts.error && !suggestions.error && <Loading />}
        {!rows?.length && rows && (
          <div className="av-surface av-empty">
            <BookUser />
            <h2>
              {text || filter
                ? "No matching contacts"
                : mode === "saved"
                  ? "Your address book"
                  : "No meetings to show"}
            </h2>
            <p>
              {mode === "saved"
                ? "Save a new contact or choose a guest from Suggested."
                : "Suggestions come from accepted meetings in this workspace."}
            </p>
          </div>
        )}
        {!!rows?.length && (
          <section className="av-surface av-rows">
            {rows.map((row) => {
              const saved = "id" in row ? row : contacts.data?.find((c) => c.email === row.email);
              const title = row.name || row.email || ("phone" in row ? row.phone : "") || "Guest";
              return (
                <div className="av-item" key={"id" in row ? row.id : row.email}>
                  <Avatar name={title} />
                  <div className="av-item-body">
                    <strong>{title}</strong>
                    <p>
                      {row.email}
                      {"meetings" in row &&
                        row.meetings > 0 &&
                        " · " + row.meetings + " past meetings"}
                    </p>
                    <div className="av-actions">
                      {tags.data
                        ?.filter((t) => saved?.tagIds.includes(t.id))
                        .map((t) => (
                          <small className="av-line" key={t.id}>
                            <Tag color={t.color} />
                            {t.name}
                          </small>
                        ))}
                    </div>
                  </div>
                  <div className="av-actions">
                    {saved?.isFavorite && <Star size={16} />}
                    <button onClick={() => edit(saved ?? { name: row.name, email: row.email })}>
                      {saved ? "Details" : "Save contact"}
                    </button>
                    {mode === "suggestions" && (
                      <button
                        className="av-icon quiet"
                        aria-label={"Dismiss " + title}
                        onClick={() =>
                          task.run(async () => {
                            await manage("contacts/suggestions/dismissals", { email: row.email });
                            refresh();
                          })
                        }
                      >
                        <X />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>
      {draft && (
        <EditContact
          contact={draft}
          tags={tags.data ?? []}
          zone={data.profile.timeZone}
          refresh={refresh}
          close={() => edit(undefined)}
        />
      )}
      {tag && (
        <Modal title="New tag" close={() => createTag(false)}>
          <form
            className="av-fields"
            onSubmit={(ev) => {
              ev.preventDefault();
              void task.run(async () => {
                await manage("contacts/tags", { name, color });
                label("");
                tags.refresh();
                createTag(false);
              });
            }}
          >
            <label>
              Tag name
              <input required value={name} onChange={(e) => label(e.target.value)} maxLength={50} />
            </label>
            <label>
              Color
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
            </label>
            <ErrorLine>{task.error}</ErrorLine>
            <button className="primary" disabled={task.pending}>
              Save tag
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
