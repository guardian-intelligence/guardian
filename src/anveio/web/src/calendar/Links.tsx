import { clipText } from "./clipText";
import { OrganizerTags, allTags, TagBadges } from "./OrganizerTags";
import { PrivateLinks } from "./PrivateLinks";
import { useOwner24HourTime } from "./ownerClock";
import { canReuse } from "./inviteTemplate";
import { directoryPath, SavedServices, ServiceEditor } from "./ServiceEditor";
import { LinkCodeDialog } from "./LinkCode";
import { EmbedBuilder } from "./EmbedBuilder";
import { Editor } from "./Editor";
import { NewLink, type InitialLink } from "./NewLink";
import { Toggle } from "./ui";
import { useState, useEffect, useRef } from "react";
import { Clock3, Ellipsis, EyeOff, Link2, Plus, Search, Trash2 } from "lucide-react";
import { absolute, manage, useTask, useData } from "./client";
import {
  linkFilters,
  prefix,
  canBookForGuest,
  publicPath,
  type LinksView,
  type LinkEditorView,
  type EventType,
} from "./model";
import { clock, dateIn, dayLabel, iso } from "./time";
import { deadline } from "./deadline";
import { SlotReview } from "./SlotReview";
import { CopyButton, ErrorLine, Modal, OpenLink, Title, Loading } from "./ui";

export function LinkTools({
  data,
  tags,
  directory,
  event: e,
  refresh,
  close,
}: {
  data: LinkEditorView;
  tags: string[];
  directory: boolean;
  event: EventType;
  refresh: () => void;
  close: () => void;
}) {
  const { run, pending, error } = useTask();
  const [deleting, setDelete] = useState(false);
  const [checking, check] = useState(false);
  const [embeds, setEmbeds] = useState(false);
  const [code, showCode] = useState(false);
  const [listing, list] = useState(false);
  const service = data.services.find((l) => l.eventTypeId === e.id);
  const url = absolute(publicPath(e, data));
  const base = "event-types/" + e.id;
  if (listing)
    return (
      <ServiceEditor
        event={e}
        current={service}
        close={close}
        done={() => {
          refresh();
          close();
        }}
      />
    );
  const cutoff = deadline(e);
  const shareCode = !e.teamId && !e.consumed && e.enabled && (!cutoff || cutoff > iso(Date.now()));
  if (code && shareCode)
    return (
      <LinkCodeDialog
        target={e.options ? { invitation: e.id } : { profile: data.profile.username, slug: e.slug }}
        close={() => showCode(false)}
      />
    );
  if (embeds)
    return <EmbedBuilder event={e} data={data} url={url} refresh={refresh} close={close} />;
  return (
    <Modal title={e.title} close={close}>
      <div className="av-stack">
        <div className="av-copy">
          <input aria-label="Link URL" readOnly value={url} onFocus={(ev) => ev.target.select()} />
          <CopyButton text={url} />
        </div>
        <OrganizerTags item={e} path={base} link options={tags} refresh={refresh} />
        <div className="av-actions">
          {!e.consumed && (
            <a className="av-btn" href={prefix + "/edit/" + e.id}>
              Edit
            </a>
          )}
          <OpenLink href={url} />
          {canBookForGuest(e) && (
            <a className="av-btn" href={prefix + "/book/" + e.id}>
              Book for a guest
            </a>
          )}
          {canReuse(e) && (
            <a className="av-btn" href={prefix + "?template=" + e.id}>
              Use as template
            </a>
          )}
          {directory && !e.options && (service || (!e.hidden && e.enabled)) && (
            <button onClick={() => list(true)}>
              {service ? "Edit Discover listing" : "List on Discover"}
            </button>
          )}
          {!e.consumed && e.enabled && <button onClick={() => setEmbeds(true)}>Embed</button>}
          {shareCode && (
            <button type="button" onClick={() => showCode(true)}>
              QR code
            </button>
          )}
          {!e.options && (
            <button
              onClick={() =>
                run(async () => {
                  const {
                    id: _id,
                    createdAt: _createdAt,
                    version: _version,
                    consumed: _consumed,
                    slug,
                    title,
                    ...rest
                  } = e;
                  await manage("event-types", {
                    ...rest,
                    slug:
                      slug.slice(0, 55).replace(/-$/, "") +
                      "-copy-" +
                      crypto.randomUUID().slice(0, 5),
                    title: clipText(title, 113) + " (copy)",
                    hidden: true,
                  });
                  refresh();
                  close();
                })
              }
              disabled={pending}
            >
              Duplicate
            </button>
          )}
          {!e.consumed && (
            <button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await manage(base, { enabled: !e.enabled }, "PATCH", e.version);
                  refresh();
                  close();
                })
              }
            >
              {e.enabled ? "Pause" : "Resume"}
            </button>
          )}
        </div>
        {!e.options && (
          <>
            <hr />
            <PrivateLinks event={e} data={data} refresh={refresh} />
          </>
        )}
        <hr />
        <details onToggle={(ev) => check(ev.currentTarget.open)}>
          <summary>Check availability</summary>
          {checking && <SlotReview data={data} event={e} />}
        </details>
        <div className="av-actions end">
          {deleting && <button onClick={() => setDelete(false)}>Keep link</button>}
          <button
            className="danger"
            disabled={pending}
            onClick={() =>
              deleting
                ? run(async () => {
                    await manage(base, {}, "DELETE", e.version);
                    refresh();
                    close();
                  })
                : setDelete(true)
            }
          >
            <Trash2 />
            {deleting ? "Confirm deletion" : "Delete link"}
          </button>
        </div>
        <ErrorLine>{error}</ErrorLine>
      </div>
    </Modal>
  );
}

export function Links({ data, refresh: reload }: { data: LinksView; refresh: () => void }) {
  const h24 = useOwner24HourTime();
  const [saved, showSaved] = useState(false);
  const [directory, chooseService] = useState("");
  const [search, setSearch] = useState("");
  const [tag, filter] = useState("");
  const [scope, scopeTo] = useState<keyof typeof linkFilters>("all");
  const [page, move] = useState(1);
  const [term, queue] = useState("");
  const first = useRef<HTMLInputElement>(null);
  const text = search.trim();
  useEffect(() => {
    if (!text) return;
    const timer = setTimeout(() => queue(text), 150);
    return () => clearTimeout(timer);
  }, [text]);
  const reset = () => {
    setSearch("");
    queue("");
    filter("");
    scopeTo("all");
    move(1);
  };
  const typing = !!text && text !== term;
  const filtered = !!text || !!tag || scope !== "all";
  const custom = filtered || page !== 1;
  const result = useData<LinksView>(
    custom && !typing ? { path: "workspace/links", body: { search: text, scope, tag, page } } : "",
    true,
  );
  const current = custom ? result.data : data;
  const tags = allTags([{ tags: current?.tags ?? data.tags }, { tags: tag ? [tag] : [] }]);
  const events = current?.events ?? [];
  const total = current?.total ?? 0;
  const changePage = (page: number) => {
    move(page);
    first.current?.focus({ preventScroll: true });
    first.current?.scrollIntoView({ block: "center" });
  };
  function refresh() {
    reload();
    if (custom) result.refresh();
  }
  const [selected, select] = useState("");
  const [creating, create] = useState(() =>
    data.teams.some((t) => t.id === new URLSearchParams(location.search).get("team")),
  );
  const [initial, setInitial] = useState<InitialLink>();
  const task = useTask();
  const id = directory || selected;
  const details = useData<LinkEditorView>(
    id
      ? "workspace?view=linkEditor&edit=" + encodeURIComponent(id)
      : creating || initial
        ? "workspace?view=linkEditor"
        : "",
    true,
  );
  const editor = details.data;
  const offer = directory ? editor?.events.find((e) => e.id === directory) : undefined;
  const active = selected ? editor?.events.find((e) => e.id === selected) : undefined;
  const dismiss = () => {
    select("");
    chooseService("");
    create(false);
    setInitial(undefined);
  };
  if (initial && editor)
    return (
      <Editor
        data={editor}
        existing={undefined}
        initial={initial}
        refresh={() => {
          reset();
          setInitial(undefined);
          create(false);
          refresh();
        }}
      />
    );
  const now = iso(Date.now());
  return (
    <>
      <Title heading="Links" sub="Manage your one-off invites and reusable booking pages.">
        <div className="av-search">
          <Search />
          <input
            type="search"
            placeholder="Search"
            aria-label="Search links"
            ref={first}
            maxLength={200}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              move(1);
            }}
          />
        </div>
        {!!data.services.length && (
          <>
            <a className="av-btn" href={directoryPath}>
              Discover
            </a>
            <button onClick={() => showSaved(true)}>Saved services</button>
          </>
        )}
        {!!data.teams.length && (
          <a className="av-btn" href={prefix + "/sequences"}>
            Sequences
          </a>
        )}
        <button className="primary" onClick={() => create(true)}>
          <Plus />
          New link
        </button>
      </Title>
      {(data.events.length > 1 || tags.length > 0 || filtered) && (
        <div className="av-actions av-link-filters">
          <select
            className="av-auto"
            aria-label="Link type or status"
            value={scope}
            onChange={(e) => {
              scopeTo(e.target.value as keyof typeof linkFilters);
              move(1);
            }}
          >
            {Object.entries(linkFilters).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
          {!!tags.length && (
            <select
              className="av-auto"
              aria-label="Filter links by tag"
              value={tag}
              onChange={(e) => {
                filter(e.target.value);
                move(1);
              }}
            >
              <option value="">All tags</option>
              {tags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          <small role="status">
            {current ? total + (total === 1 ? " link" : " links") : result.error ? "" : "Checking…"}
          </small>
          {filtered && (
            <button className="quiet" onClick={reset}>
              Reset filters
            </button>
          )}
        </div>
      )}
      <ErrorLine>{task.error}</ErrorLine>
      {(id || creating || initial) && !editor && (
        <Modal title="Link settings" close={dismiss}>
          {details.error ? (
            <>
              <ErrorLine>{details.error}</ErrorLine>
              <button onClick={details.refresh}>Try again</button>
            </>
          ) : (
            <Loading />
          )}
        </Modal>
      )}
      {creating && editor && (
        <NewLink data={editor} close={() => create(false)} start={setInitial} />
      )}
      {result.error ? (
        <div className="av-actions">
          <ErrorLine>{result.error}</ErrorLine>
          <button onClick={result.refresh}>Retry search</button>
        </div>
      ) : !current ? (
        <Loading />
      ) : !events.length ? (
        <div className="av-surface av-empty">
          <Link2 />
          <h2>{filtered ? "No matching links" : "Create your first booking link"}</h2>
          {!filtered && (
            <>
              <p>Offer specific times or let guests pick from your working hours.</p>
              <div className="av-actions">
                <a className="av-btn primary" href={prefix}>
                  One-off invite
                </a>
                <button onClick={() => create(true)}>Reusable link</button>
              </div>
            </>
          )}
        </div>
      ) : (
        <section className="av-surface av-rows">
          {events.map((e) => {
            const path = publicPath(e, data);
            const cutoff = deadline(e);
            const service = data.services.find((l) => l.eventTypeId === e.id);
            const status = e.consumed
              ? e.bookingStatus
                ? {
                    accepted: "Booked",
                    pending: "Pending",
                    rejected: "Declined",
                    cancelled: "Cancelled",
                  }[e.bookingStatus]
                : "Closed"
              : !e.enabled
                ? "Paused"
                : cutoff && cutoff <= now
                  ? "Expired"
                  : "";
            const zone = e.timeZone ?? data.profile.timeZone;
            return (
              <div className="av-item" key={e.id}>
                <div className="av-item-body" style={{ borderColor: e.color }}>
                  <div className="av-actions">
                    {e.consumed ? (
                      <strong>{e.title}</strong>
                    ) : (
                      <a href={prefix + "/edit/" + e.id}>
                        <strong>{e.title}</strong>
                      </a>
                    )}
                    <small>{e.options ? "One-off invite" : path}</small>
                    {!status && e.holdOptions && <span className="av-badge">Times reserved</span>}
                  </div>
                  <div className="av-actions">
                    <span className="av-badge">
                      <Clock3 />
                      {e.lengthInMinutes} min
                    </span>
                    {status && <span className="av-badge">{status}</span>}
                    {e.hidden && !e.options && (
                      <span className="av-badge">
                        <EyeOff />
                        Hidden
                      </span>
                    )}
                    {e.options?.map((t) => (
                      <small key={t}>
                        {dayLabel(dateIn(t, zone))} · {clock(t, zone, h24)}
                      </small>
                    ))}
                    <TagBadges tags={e.tags} />
                  </div>
                </div>
                <div className="av-actions">
                  {!!data.services.length &&
                    !e.options &&
                    (!!service || (!e.hidden && !status)) && (
                      <button
                        className="quiet"
                        aria-label={
                          (service ? "Manage listing for " : "List on Discover · ") + e.title
                        }
                        onClick={() => chooseService(e.id)}
                      >
                        {service ? "Listed" : "List on Discover"}
                      </button>
                    )}
                  {e.options && e.mode === "personal" && (
                    <a className="av-btn quiet" href={prefix + "/invitation/" + e.id}>
                      View status
                    </a>
                  )}
                  {!e.options && (
                    <Toggle
                      label="Hidden"
                      checked={e.hidden}
                      onChange={(hidden) =>
                        void task.run(async () => {
                          await manage("event-types/" + e.id, { hidden }, "PATCH", e.version);
                          refresh();
                        })
                      }
                    />
                  )}
                  {!status && (
                    <>
                      <OpenLink compact href={path} />
                      <CopyButton compact text={absolute(path)} />
                    </>
                  )}
                  <button
                    aria-label={"Options for " + e.title}
                    className="av-icon"
                    onClick={() => select(e.id)}
                  >
                    <Ellipsis />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
      {current && total > current.pageSize && (
        <div className="av-actions end">
          <small>
            {(current.page - 1) * current.pageSize + 1}–
            {(current.page - 1) * current.pageSize + events.length} of {total}
          </small>
          <button
            type="button"
            disabled={current.page <= 1}
            onClick={() => changePage(current.page - 1)}
          >
            Previous links
          </button>
          <button
            type="button"
            disabled={current.page * current.pageSize >= total}
            onClick={() => changePage(current.page + 1)}
          >
            Next links
          </button>
        </div>
      )}
      {saved && <SavedServices close={() => showSaved(false)} />}
      {offer && editor && (
        <ServiceEditor
          event={offer}
          current={editor.services.find((l) => l.eventTypeId === offer.id)}
          close={() => chooseService("")}
          done={() => {
            chooseService("");
            refresh();
          }}
        />
      )}
      {active && editor && (
        <LinkTools
          data={editor}
          event={active}
          tags={current?.tags ?? data.tags}
          directory={!!data.services.length}
          refresh={() => {
            refresh();
            details.refresh();
          }}
          close={() => select("")}
        />
      )}
    </>
  );
}
