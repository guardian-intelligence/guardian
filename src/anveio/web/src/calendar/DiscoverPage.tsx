import { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  ChevronDown,
  Clock3,
  Dumbbell,
  Flower2,
  Grid2X2,
  HandHeart,
  Heart,
  House,
  List,
  MapPin,
  Monitor,
  Music2,
  PawPrint,
  Scissors,
  Search,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Users,
  Video,
  Waves,
  X,
} from "lucide-react";
import { useData } from "./client";
import {
  type Card,
  type LocalDirectory,
  type Results,
  type Category,
  categories,
  categoryNames,
  sorts,
  timeFrames,
  dayParts,
} from "./discoverModel";
import { prefix } from "./model";
import { clock, dateIn, dayLabel, deviceZone } from "./time";
import { Brand, CopyButton, ErrorLine, Loading, Modal, PageError, Segments } from "./ui";

const base = prefix + "/discover";
const key = "anveio.calendar.discover.favorites";
const art: Record<Category, typeof Scissors> = {
  barbers: Scissors,
  medical: Flower2,
  coaching: HandHeart,
  consulting: Building2,
  lessons: Music2,
  pets: PawPrint,
  sports: Dumbbell,
  dance: Waves,
  social: Users,
  "online-services": Video,
  saas: Monitor,
  "home-services": House,
  other: Shapes,
};
const dayNames = { today: "Today", tomorrow: "Tomorrow", this_week: "This week" };
const partNames = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
const sortNames = {
  recommended: "Recommended",
  cheapest: "Cheapest",
  soonest: "Soonest",
  duration: "Shortest",
};
const get = (q: URLSearchParams, key: string) => q.get(key) ?? "";
function choices(q: URLSearchParams, patch: Record<string, string>) {
  const next = new URLSearchParams(q);
  for (const [key, value] of Object.entries(patch))
    if (value) next.set(key, value);
    else next.delete(key);
  if (!patch.page) next.delete("page");
  return next;
}
function localFavorites(): string[] {
  try {
    const favorites = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(favorites)
      ? favorites.filter((id) => typeof id === "string" && /^[a-f\d-]{36}$/.test(id)).slice(0, 50)
      : [];
  } catch {
    return [];
  }
}
function Illustration({ category, mini = false }: { category: Category; mini?: boolean }) {
  const Icon = art[category];
  const hue = [18, 163, 345, 222, 264, 34, 101, 310, 194, 228, 254, 16, 150][
    categories.indexOf(category)
  ];
  return (
    <div
      className={"av-service-art" + (mini ? " av-mini-art" : "")}
      style={{ "--h": hue } as CSSProperties}
      aria-hidden="true"
    >
      <Icon />
    </div>
  );
}
function Fan() {
  const featured: Category[] = [
    "sports",
    "barbers",
    "lessons",
    "medical",
    "pets",
    "consulting",
    "dance",
  ];
  return (
    <div className="av-discover-front-fan" aria-hidden="true">
      {featured.map((id, i) => (
        <div key={id} style={{ "--angle": (i - 3) * 10 + "deg" } as CSSProperties}>
          <Illustration category={id} />
        </div>
      ))}
    </div>
  );
}
type LikeProps = { favorites: string[]; save: (id: string) => void };
function Favorite({ card, favorites, save }: LikeProps & { card: Card }) {
  const liked = favorites.includes(card.listingId);
  return (
    <button
      className="av-icon av-heart"
      aria-label={(liked ? "Unsave " : "Save ") + card.title}
      title={liked ? "Remove from this device" : "Save on this device"}
      onClick={() => save(card.listingId)}
    >
      <Heart fill={liked ? "currentColor" : "none"} />
    </button>
  );
}
function when(card: Card, zone: string) {
  if (!card.nextAvailableSlot) return "Check available times";
  return (
    dayLabel(dateIn(card.nextAvailableSlot, zone)) +
    " · " +
    clock(card.nextAvailableSlot, zone, false, true)
  );
}
function city(card: Card) {
  return card.online ? "Online" : [card.neighborhood, card.city].filter(Boolean).join(", ");
}
function Values({ card }: { card: Card }) {
  return (
    <div className="av-actions">
      <strong>{card.price}</strong>
      {!!card.newClientDiscountPercent && (
        <span className="av-badge">{card.newClientDiscountPercent}% off first visit</span>
      )}
    </div>
  );
}

function pickSlot(card: Card, zone: string) {
  const url = new URL(card.bookingUrl);
  if (card.nextAvailableSlot) {
    url.searchParams.set("date", dateIn(card.nextAvailableSlot, zone));
    url.searchParams.set("slot", card.nextAvailableSlot);
    url.searchParams.set("timeZone", zone);
    url.searchParams.set("duration", String(card.durationMinutes));
  }
  return url.href;
}
function ServicePanel({
  id,
  zone,
  close,
  ...like
}: LikeProps & { id: string; zone: string; close: () => void }) {
  const state = useData<Card[]>(
    "discover/listings/provider?" + new URLSearchParams({ listingId: id, timeZone: zone }),
  );
  const selected = state.data?.find((c) => c.listingId === id);
  const items = state.data?.filter((c) => c.listingId !== id) ?? [];
  return (
    <Modal wide title={selected?.provider ?? "Services"} close={close}>
      {state.error ? (
        <ErrorLine>
          This listing is no longer available. Close to search for another service.
        </ErrorLine>
      ) : !selected ? (
        <Loading />
      ) : (
        <div className="av-stack av-service-detail">
          <small>
            {items.length + 1} {items.length ? "services" : "service"} · Times shown in{" "}
            {zone.replaceAll("_", " ")}
          </small>
          {[selected, ...items].map((card) => (
            <article key={card.listingId} className="av-surface av-pad av-stack">
              <div className="av-row">
                <div className="av-line">
                  <Illustration category={card.category} mini />
                  <div>
                    <h2>{card.title}</h2>
                    <small>
                      {categoryNames[card.category]} · {city(card)}
                    </small>
                  </div>
                </div>
                <Favorite {...like} card={card} />
              </div>
              {card.description && <p className="av-description">{card.description}</p>}
              <div className="av-actions">
                <span className="av-line">
                  <Clock3 />
                  {card.durationMinutes} min
                </span>
                <Values card={card} />
              </div>
              <div className="av-actions">
                {card.nextAvailableSlot && (
                  <a className="av-btn" href={pickSlot(card, zone)}>
                    <CalendarDays />
                    {when(card, zone)}
                  </a>
                )}
                <a
                  className="av-btn primary"
                  href={card.bookingUrl}
                  aria-label={"Book " + card.title}
                >
                  Book <ArrowRight />
                </a>
                <CopyButton compact label="Copy service link" text={card.pageUrl} />
              </div>
            </article>
          ))}
          <small>Prices are provided by the host. No payment is collected here.</small>
        </div>
      )}
    </Modal>
  );
}

type Update = (patch: Record<string, string>) => void;
function DirectoryForm({
  q,
  catalog,
  find,
}: {
  q: URLSearchParams;
  catalog: LocalDirectory;
  find: Update;
}) {
  const [area, place] = useState(get(q, "area"));
  const [online, remote] = useState(
    get(q, "onlineOnly") === "true" ||
      (!get(q, "area") && !catalog.areas.length && catalog.online > 0),
  );
  const [service, type] = useState(get(q, "query"));
  const [open, show] = useState(false);
  const [when, set] = useState(get(q, "availableWithin") as (typeof timeFrames)[number] | "");
  const [day, part] = useState(get(q, "partOfDay") as (typeof dayParts)[number] | "");
  const time =
    [when && dayNames[when], day && partNames[day]].filter(Boolean).join(" · ") || "Any time";
  return (
    <>
      <form
        className="av-service-search"
        onSubmit={(ev) => {
          ev.preventDefault();
          find({
            area: online ? "" : area,
            onlineOnly: online ? "true" : "",
            query: service,
            availableWithin: when,
            partOfDay: day,
            neighborhood: area !== get(q, "area") || online ? "" : get(q, "neighborhood"),
          });
        }}
      >
        <div className="av-find-place">
          <label>
            Where
            <input
              value={online ? "Online" : area}
              readOnly={online}
              list="av-local-areas"
              aria-label="Where"
              maxLength={80}
              placeholder="City or ZIP"
              onChange={(e) => place(e.target.value)}
            />
          </label>
          <datalist id="av-local-areas">
            {catalog.areas.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
          <button
            type="button"
            className="quiet av-icon"
            title={online ? "Choose a city" : "Search online services"}
            aria-label={online ? "Choose a city" : "Search online services"}
            onClick={() => remote(!online)}
          >
            {online ? <MapPin /> : <Video />}
          </button>
        </div>
        <button className="av-discover-front-when" type="button" onClick={() => show(true)}>
          <span>When</span>
          <span>
            {time}
            <ChevronDown />
          </span>
        </button>
        <label>
          What
          <input
            aria-label="What"
            type="search"
            value={service}
            onChange={(e) => type(e.target.value)}
            maxLength={100}
            placeholder="Lesson, haircut, consultation…"
          />
        </label>
        <button className="primary">
          <Search />
          Search
        </button>
      </form>
      {open && (
        <Modal title="When works for you?" close={() => show(false)}>
          <div className="av-stack">
            <label>Availability</label>
            <Segments
              label="Availability"
              value={when}
              choose={set}
              values={[["", "Any time"], ...timeFrames.map((t) => [t, dayNames[t]] as const)]}
            />
            <label>Time of day</label>
            <Segments
              label="Time of day"
              value={day}
              choose={part}
              values={[["", "Any time"], ...dayParts.map((t) => [t, partNames[t]] as const)]}
            />
            <p>
              Morning ends at noon. Evening starts at 5pm. Times are local to{" "}
              {deviceZone().replaceAll("_", " ")}.
            </p>
            <div className="av-actions end">
              <button
                type="button"
                onClick={() => {
                  set("");
                  part("");
                }}
              >
                Reset
              </button>
              <button className="primary" type="button" onClick={() => show(false)}>
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function Filters({
  q,
  catalog,
  find,
  close,
}: {
  q: URLSearchParams;
  catalog: LocalDirectory;
  find: Update;
  close: () => void;
}) {
  const [filter, set] = useState(q);
  const read = (key: string) => get(filter, key);
  const update = (key: string, val: string) => set(choices(filter, { [key]: val }));
  const reset = {
    category: "",
    maximumPrice: "",
    maximumDurationMinutes: "",
    neighborhood: "",
    discount: "",
  };
  const max = read("maximumPrice");
  return (
    <Modal title="Filter services" close={close}>
      <form
        className="av-stack"
        onSubmit={(e) => {
          e.preventDefault();
          find(Object.fromEntries(Object.keys(reset).map((k) => [k, read(k)])));
          close();
        }}
      >
        <label>
          Category
          <select value={read("category")} onChange={(ev) => update("category", ev.target.value)}>
            <option value="">All services</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {categoryNames[c]}
              </option>
            ))}
          </select>
        </label>
        {read("onlineOnly") !== "true" && !!catalog.neighborhoods.length && (
          <label>
            Neighborhood
            <select
              value={read("neighborhood")}
              onChange={(ev) => update("neighborhood", ev.target.value)}
            >
              <option value="">All neighborhoods</option>
              {catalog.neighborhoods.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Duration
          <select
            value={read("maximumDurationMinutes")}
            onChange={(ev) => update("maximumDurationMinutes", ev.target.value)}
          >
            <option value="">Any length</option>
            {[15, 30, 45, 60, 90, 120, 180, 240].map((n) => (
              <option key={n} value={n}>
                Up to {n} min
              </option>
            ))}
          </select>
        </label>
        <label>
          Maximum price · {max ? "$" + max : "Any price"}
          <input
            type="range"
            aria-label="Maximum price"
            min={0}
            max={505}
            step={5}
            value={max || "505"}
            onChange={(ev) =>
              update("maximumPrice", ev.target.value === "505" ? "" : ev.target.value)
            }
          />
        </label>
        <label className="av-check">
          <input
            type="checkbox"
            checked={read("discount") === "true"}
            onChange={(ev) => update("discount", ev.target.checked ? "true" : "")}
          />
          New client offers
        </label>
        <div className="av-actions end">
          <button type="button" onClick={() => set(choices(q, reset))}>
            Reset filters
          </button>
          <button className="primary">Apply filters</button>
        </div>
      </form>
    </Modal>
  );
}

function cardsFor(favorites: string[], q: URLSearchParams, zone: string) {
  if (q.get("saved") === "1") {
    if (!favorites.length) return "";
    return (
      "discover/listings?" +
      new URLSearchParams({
        ids: favorites.join(","),
        includeNextAvailable: "true",
        timeZone: zone,
      })
    );
  }
  if (!q.get("search")) return "";
  return (
    "discover/listings/search?" +
    choices(q, { timeZone: zone, page: get(q, "page") || "1" }).toString()
  );
}
function safeQuery() {
  const q = new URLSearchParams(location.search);
  const result = new URLSearchParams();
  for (const k of [
    "search",
    "area",
    "query",
    "category",
    "availableWithin",
    "partOfDay",
    "maximumPrice",
    "maximumDurationMinutes",
    "discount",
    "neighborhood",
    "sort",
    "page",
    "onlineOnly",
    "saved",
  ]) {
    const raw = q.get(k);
    if (!raw || raw.length > 100) continue;
    if (k === "availableWithin" && !timeFrames.some((t) => t === raw)) continue;
    if (k === "partOfDay" && !dayParts.some((t) => t === raw)) continue;
    result.set(k, raw);
  }
  return result;
}
export function Discover({ id }: { id: string }) {
  const [q, set] = useState(safeQuery);
  const [panel, open] = useState(id);
  const [filter, show] = useState(false);
  const [mode, layout] = useState<"Grid" | "List">("Grid");
  const [favorites, write] = useState(localFavorites);
  const [warning, warn] = useState("");
  const zone = deviceZone();
  const catalog = useData<LocalDirectory>("discover/catalog");
  const results = useData<Results | { listings: Card[] }>(cardsFor(favorites, q, zone));
  const rows = results.data;
  const search = rows && "results" in rows ? rows : undefined;
  const saved = q.get("saved") === "1";
  const landing = !q.get("search") && !saved;
  const entries = rows && "listings" in rows ? rows.listings : (search?.results ?? []);
  const total = search?.totalMatches ?? entries.length;
  const page = Number(q.get("page") || 1);
  const closePage = () => {
    open("");
    history.replaceState(history.state, "", base + (q.size ? "?" + q.toString() : ""));
  };
  function find(patch: Record<string, string>) {
    const next = choices(q, { search: "1", saved: "", ...patch });
    history.replaceState(history.state, "", base + "?" + next.toString());
    set(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function select(card: Card) {
    open(card.listingId);
    history.replaceState(history.state, "", card.path + (q.size ? "?" + q.toString() : ""));
  }
  function save(uid: string) {
    warn("");
    if (!favorites.includes(uid) && favorites.length >= 50) {
      warn("Remove a saved service before adding more than 50.");
      return;
    }
    const next = favorites.includes(uid) ? favorites.filter((f) => f !== uid) : [uid, ...favorites];
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      warn("These favorites will only be kept until the page closes.");
    }
    write(next);
  }
  const visitor = { save, favorites };
  useEffect(() => {
    if (!saved || !rows || !("listings" in rows)) return;
    const available = new Set(rows.listings.map((c) => c.listingId));
    if (favorites.some((f) => !available.has(f))) {
      const keep = favorites.filter((f) => available.has(f));
      write(keep);
      try {
        localStorage.setItem(key, JSON.stringify(keep));
      } catch {
        warn("Unable to update this device’s saved items.");
      }
    }
  }, [rows, saved, favorites]);
  if (catalog.error) return <PageError error={catalog.error} reload={catalog.refresh} />;
  if (!catalog.data) return <Loading />;
  const facts = catalog.data;
  return (
    <main className={"av-discover-front" + (landing ? " av-discover-front-home" : "")}>
      <header className="av-row">
        <a href={base}>
          <Brand />
          <span>Discover</span>
        </a>
        <a href={base + "?saved=1"} className="av-btn">
          <Heart />
          Saved {favorites.length || ""}
        </a>
      </header>
      {landing && (
        <div className="av-discover-front-title">
          <Fan />
          <h1>Find a service. Pick a time.</h1>
          <p>Explore local and online services with live availability.</p>
        </div>
      )}
      {!saved && <DirectoryForm key={q.toString()} q={q} catalog={facts} find={find} />}
      <ErrorLine>{warning || results.error}</ErrorLine>

      {landing ? (
        <section className="av-service-browse">
          <div className="av-row">
            <h2>Browse by category</h2>
            {!!facts.online && (
              <button className="quiet" onClick={() => find({ onlineOnly: "true" })}>
                <Video />
                Online services
              </button>
            )}
          </div>
          {!facts.total ? (
            <div className="av-empty av-surface">
              <Building2 />
              <h3>No local listings yet</h3>
              <p>When organizers list their services, they’ll appear here.</p>
            </div>
          ) : (
            <>
              <div className="av-service-groups">
                {facts.categories.map(({ id, count }) => (
                  <button
                    key={id}
                    onClick={() =>
                      find({
                        category: id,
                        onlineOnly:
                          !facts.areas.length || id === "saas" || id === "online-services"
                            ? "true"
                            : "",
                        area: facts.areas.length === 1 ? facts.areas[0]! : "",
                      })
                    }
                  >
                    <Illustration category={id} mini />
                    <div>
                      <strong>{categoryNames[id]}</strong>
                      <small>
                        {count} {count === 1 ? "service" : "services"}
                      </small>
                    </div>
                    <ArrowRight />
                  </button>
                ))}
              </div>
              <div className="av-actions av-discover-front-quick">
                {!!facts.areas.length && (
                  <span className="av-line">
                    <MapPin />
                    Browse in
                  </span>
                )}
                {facts.areas.slice(0, 6).map((a) => (
                  <button key={a} onClick={() => find({ area: a })}>
                    {a}
                  </button>
                ))}
                <button
                  onClick={() =>
                    find({
                      discount: "true",
                      onlineOnly: facts.areas.length ? "" : "true",
                      area: facts.areas[0] ?? "",
                    })
                  }
                >
                  <Sparkles />
                  New client offers
                </button>
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="av-stack av-discovery-results">
          <div className="av-row">
            <div>
              <h1>
                {saved
                  ? "Saved services"
                  : q.get("onlineOnly") === "true"
                    ? "Online services"
                    : search?.searchedArea || "Search results"}
              </h1>
              <small>
                {total} {total === 1 ? "service" : "services"} ·{" "}
                {saved ? "Saved on this device" : zone.replaceAll("_", " ")}
              </small>
            </div>
            <div className="av-actions">
              {!saved && (
                <>
                  <button onClick={() => show(true)}>
                    <SlidersHorizontal />
                    Filters
                  </button>
                  <select
                    aria-label="Sort services"
                    className="av-auto"
                    value={get(q, "sort") || "recommended"}
                    onChange={(ev) => find({ sort: ev.target.value })}
                  >
                    {sorts.map((key) => (
                      <option key={key} value={key}>
                        {sortNames[key]}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <Segments
                label="Service layout"
                choose={layout}
                value={mode}
                values={[
                  ["Grid", <Grid2X2 aria-label="Grid" />],
                  ["List", <List aria-label="List" />],
                ]}
              />
            </div>
          </div>
          {!saved && (
            <div className="av-actions">
              {(
                [
                  "category",
                  "neighborhood",
                  "maximumDurationMinutes",
                  "maximumPrice",
                  "discount",
                ] as const
              ).map((k) => {
                const v = q.get(k);
                if (!v) return null;
                const name =
                  k === "category"
                    ? categoryNames[categories.find((c) => c === v) ?? "other"]
                    : k === "maximumDurationMinutes"
                      ? "Up to " + v + " min"
                      : k === "maximumPrice"
                        ? "Up to $" + v
                        : k === "discount"
                          ? "New client offers"
                          : v;
                return (
                  <button key={k} className="av-chip" onClick={() => find({ [k]: "" })}>
                    {name}
                    <X />
                  </button>
                );
              })}
            </div>
          )}
          {!!search?.widenedFrom && (
            <p>No matches in {search.widenedFrom}. Showing the rest of the area.</p>
          )}
          {!!search?.broadenedFrom && (
            <p>No direct match. Showing other services in this category.</p>
          )}
          {search?.areaNeeded ? (
            <div className="av-empty av-surface">
              <MapPin />
              <h2>{search.areaNotFound ? "We couldn’t find that area" : "Choose an area"}</h2>
              <p>Search by city or postal code, or try online services.</p>
              <div className="av-actions">
                {facts.areas.map((city) => (
                  <button key={city} onClick={() => find({ area: city, onlineOnly: "" })}>
                    {city}
                  </button>
                ))}
                <button onClick={() => find({ area: "", onlineOnly: "true" })}>
                  Online services
                </button>
              </div>
            </div>
          ) : !rows && !results.error && (!saved || favorites.length) ? (
            <Loading />
          ) : !entries.length ? (
            <div className="av-empty av-surface">
              <Search />
              <h2>{saved ? "Nothing saved here yet" : "No matching services"}</h2>
              <a href={base} className="av-btn">
                Browse services
              </a>
            </div>
          ) : (
            <div className={"av-service-results " + mode.toLowerCase()}>
              {entries.map((c) => (
                <article key={c.listingId} className="av-surface av-discovery-card">
                  <button
                    className="av-service-open"
                    aria-label={"Options for " + c.title}
                    onClick={() => select(c)}
                  >
                    <Illustration category={c.category} />
                  </button>
                  <Favorite {...visitor} card={c} />
                  <div className="av-card-details">
                    <small>
                      {city(c)} · {c.durationMinutes} min
                    </small>
                    <h2 className="av-subheading">{c.title}</h2>
                    <p>{c.provider}</p>
                    <Values card={c} />
                    <button className="quiet" onClick={() => select(c)}>
                      View options
                      <ArrowRight />
                    </button>
                    <a className="av-btn" href={pickSlot(c, zone)}>
                      <CalendarDays />
                      {when(c, zone)}
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
          {!!search && total > 24 && (
            <div className="av-actions end">
              <button disabled={page <= 1} onClick={() => find({ page: String(page - 1) })}>
                Previous
              </button>
              Page {page} of {Math.ceil(total / 24)}
              <button
                disabled={page * 24 >= total}
                onClick={() => find({ page: String(page + 1) })}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
      {filter && <Filters catalog={facts} q={q} find={find} close={() => show(false)} />}
      {panel && <ServicePanel {...visitor} id={panel} zone={zone} close={closePage} />}
    </main>
  );
}
