import { useState } from "react";
import { ArrowUpRight, Heart, Search, Store, Trash2 } from "lucide-react";
import { absolute, manage, useData, useTask } from "./client";
import { prefix, type EventType } from "./model";
import {
  categories,
  categoryNames,
  type Service,
  type ListingDraft,
  type DemandReview,
  type Card,
} from "./discoverModel";
import { CopyButton, ErrorLine, Loading, Modal, OpenLink, Toggle } from "./ui";
import { dayLabel } from "./time";

export const directoryPath = prefix + "/discover";
export function ServiceEditor({
  event: e,
  current,
  done,
  close,
}: {
  event: EventType;
  current: Service | undefined;
  done: () => void;
  close: () => void;
}) {
  const [draft, set] = useState<ListingDraft>(() =>
    current
      ? {
          eventTypeId: e.id,
          headline: current.headline,
          description: current.description,
          category: current.category,
          subcategory: current.subcategory,
          city: current.city,
          online: current.online,
          neighborhood: current.neighborhood,
          postalCode: current.postalCode,
          priceInCents: current.priceInCents,
          newClientDiscountPercent: current.newClientDiscountPercent,
        }
      : {
          eventTypeId: e.id,
          headline: "",
          description: "",
          category: "other",
          subcategory: "",
          online: false,
          city: "",
          neighborhood: "",
          postalCode: "",
          priceInCents: null,
          newClientDiscountPercent: null,
        },
  );
  const [price, setPrice] = useState(
    draft.priceInCents === null ? "" : String(draft.priceInCents / 100),
  );
  const saved = useData<{ favorites: Card[] }>(current ? "discover/favorites" : "", true);
  const favorite = current && saved.data?.favorites.some((c) => c.listingId === current.id);
  const [removing, remove] = useState(false);
  const task = useTask();
  const edit = (patch: Partial<ListingDraft>) => set({ ...draft, ...patch });
  const path = "discover/services" + (current ? "/" + current.id : "");
  const persist = (del = false) =>
    task.run(async () => {
      await manage(
        path,
        del
          ? {}
          : {
              ...draft,
              priceInCents: price ? Math.round(Number(price) * 100) : null,
              newClientDiscountPercent: Number(price) > 0 ? draft.newClientDiscountPercent : null,
            },
        del ? "DELETE" : current ? "PATCH" : "POST",
        current?.version,
      );
      done();
    });
  const save = current ? "Save listing" : "List service";
  return (
    <Modal title={current ? "Edit Discover listing" : "List on Discover"} close={close} wide>
      <form
        className="av-stack"
        onSubmit={(ev) => {
          ev.preventDefault();
          void persist();
        }}
      >
        <div className="av-row">
          <span className="av-line">
            <Store />
            {e.title} · {e.lengthInMinutes} min
          </span>
          {current && <OpenLink href={directoryPath + "/" + current.id} label="View listing" />}
        </div>
        <p>
          This lists a service in this Anveio workspace. It won’t post to any external marketplace
          or collect payments.
        </p>
        <label>
          Service headline
          <input
            placeholder={e.title}
            maxLength={120}
            value={draft.headline}
            onChange={(ev) => edit({ headline: ev.target.value })}
          />
        </label>
        <label>
          Service description
          <textarea
            placeholder={e.description || "Describe what a visitor can book."}
            value={draft.description}
            rows={2}
            maxLength={2000}
            onChange={(ev) => edit({ description: ev.target.value })}
          />
        </label>
        <small>
          Empty fields use the link title and description. Hidden or paused links disappear from
          search.
        </small>
        <div className="av-row">
          <label>
            Category
            <select
              value={draft.category}
              onChange={(ev) => {
                const category = ev.target.value as ListingDraft["category"];
                edit({
                  category,
                  online: draft.online || ["saas", "online-services"].includes(category),
                });
              }}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {categoryNames[c]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Specialty
            <input
              value={draft.subcategory}
              placeholder="e.g. piano"
              maxLength={64}
              pattern="[a-z0-9-]*"
              onChange={(ev) =>
                edit({ subcategory: ev.target.value.toLowerCase().replaceAll(" ", "-") })
              }
            />
          </label>
        </div>
        <Toggle
          label="Online service"
          checked={draft.online}
          onChange={(online) => edit({ online })}
        />
        {!draft.online && (
          <div className="av-row">
            <label>
              City
              <input
                required
                value={draft.city}
                maxLength={80}
                onChange={(ev) => edit({ city: ev.target.value })}
              />
            </label>
            <label>
              Neighborhood
              <input
                value={draft.neighborhood}
                maxLength={80}
                onChange={(ev) => edit({ neighborhood: ev.target.value })}
              />
            </label>
            <label>
              ZIP or postal code
              <input
                value={draft.postalCode}
                maxLength={16}
                onChange={(ev) => edit({ postalCode: ev.target.value })}
              />
            </label>
          </div>
        )}
        <div className="av-row">
          <label>
            Price in USD
            <input
              type="number"
              placeholder="Price on request"
              min={0}
              max={1000000}
              step={0.01}
              value={price}
              onChange={(ev) => setPrice(ev.target.value)}
            />
          </label>
          {Number(price) > 0 && (
            <label>
              New client discount (%)
              <input
                type="number"
                placeholder="No discount"
                min={1}
                max={100}
                value={draft.newClientDiscountPercent ?? ""}
                onChange={(ev) =>
                  edit({ newClientDiscountPercent: Number(ev.target.value) || null })
                }
              />
            </label>
          )}
        </div>
        {current && (
          <div className="av-actions">
            {e.enabled && !e.hidden && saved.data && (
              <button
                type="button"
                onClick={() =>
                  task.run(async () => {
                    await manage(
                      "discover/favorites/" + current.id,
                      {},
                      favorite ? "DELETE" : "PUT",
                    );
                    saved.refresh();
                  })
                }
              >
                <Heart fill={favorite ? "currentColor" : "none"} />
                {favorite ? "Remove favorite" : "Favorite"}
              </button>
            )}
            <CopyButton
              text={absolute(directoryPath + "/" + current.id)}
              label="Copy listing link"
            />
            {!removing ? (
              <button type="button" className="quiet danger" onClick={() => remove(true)}>
                Remove from Discover
              </button>
            ) : (
              <>
                <button type="button" onClick={() => remove(false)}>
                  Keep
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={task.pending}
                  onClick={() => persist(true)}
                >
                  Remove listing
                </button>
              </>
            )}
          </div>
        )}
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={removing || task.pending}>
            {save}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SavedItem({ card }: { card: Card }) {
  return (
    <a className="av-line" href={card.path}>
      <strong>{card.title}</strong> · {card.price}
      <ArrowUpRight />
    </a>
  );
}
export function SavedServices({ close }: { close: () => void }) {
  const f = useData<{ favorites: Card[] }>("discover/favorites", true);
  const d = useData<DemandReview[]>("discover/service-requests", true);
  const [area, where] = useState("");
  const [service, seek] = useState("");
  const [category, choose] = useState<string>("other");
  const task = useTask();
  return (
    <Modal title="Saved on Discover" close={close}>
      <div className="av-stack">
        <h3 className="av-line">
          <Heart />
          Workspace favorites
        </h3>
        {f.data && !f.data.favorites.length && (
          <p>No saved services. Save a service from its listing in Links.</p>
        )}
        {f.data?.favorites.map((card) => (
          <div key={card.listingId} className="av-row">
            <SavedItem card={card} />
            <button
              aria-label={"Remove favorite " + card.title}
              className="av-icon quiet"
              onClick={() =>
                task.run(async () => {
                  await manage("discover/favorites/" + card.listingId, {}, "DELETE");
                  f.refresh();
                })
              }
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <hr />
        <h3 className="av-line">
          <Search />
          Requests
        </h3>
        <p>Keep a search for 90 days and see matching services here. No emails go out.</p>
        <form
          className="av-stack"
          onSubmit={(ev) => {
            ev.preventDefault();
            void task.run(async () => {
              await manage("discover/service-requests", { category, service, searchedArea: area });
              seek("");
              d.refresh();
            });
          }}
        >
          <label>
            Service needed
            <input
              maxLength={80}
              required
              value={service}
              onChange={(ev) => seek(ev.target.value)}
            />
          </label>
          <div className="av-row">
            <label>
              Category
              <select value={category} onChange={(e) => choose(e.target.value)}>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {categoryNames[c]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Area
              <input
                value={area}
                maxLength={80}
                placeholder="Online only"
                onChange={(e) => where(e.target.value)}
              />
            </label>
          </div>
          <button className="primary start" disabled={task.pending}>
            Save request
          </button>
        </form>
        {d.data?.map((r) => (
          <div key={r.id} className="av-stack av-subgroup">
            <div className="av-row">
              <div>
                <h3>{r.service}</h3>
                <small>
                  {r.searchedArea || "Online"} · Until {dayLabel(r.expiresAt.slice(0, 10))}
                </small>
              </div>
              <button
                className="av-icon quiet"
                aria-label={"Remove request " + r.service}
                onClick={() =>
                  task.run(async () => {
                    await manage("discover/service-requests/" + r.id, {}, "DELETE");
                    d.refresh();
                  })
                }
              >
                <Trash2 />
              </button>
            </div>
            {r.matches.length ? (
              r.matches.map((m) => <SavedItem key={m.listingId} card={m} />)
            ) : (
              <small>No matches yet</small>
            )}
          </div>
        ))}
        {!d.data && !d.error && <Loading />}
        <ErrorLine>{task.error || d.error || f.error}</ErrorLine>
      </div>
    </Modal>
  );
}
