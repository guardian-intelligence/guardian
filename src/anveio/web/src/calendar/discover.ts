import * as v from "valibot";
import {
  categories,
  categoryNames,
  dayParts,
  demandSchema,
  dollars,
  listingSchema,
  sorts,
  timeFrames,
  type Card,
  type Demand,
  type LocalDirectory,
  type Results,
  type Service,
} from "./discoverModel";
import {
  idSchema,
  line,
  linkOwner,
  prefix,
  publicPath,
  zoneSchema,
  type CalendarState,
  type EventType,
} from "./model";
import { candidates, zoneFor } from "./availability";
import { dateIn, dayAt, dayIndex, iso, wall } from "./time";
import { checkVersion, unknown, type Call } from "./request";
import { conflict, fail, invalid, parse, requireValue } from "./errors";

type Entry = { listing: Service; e: EventType };
const fold = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const unique = (strings: string[]) =>
  [...new Set(strings.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const areaMatches = (a: Service, area: string) =>
  !!area && [a.city, a.postalCode].some((k) => fold(k) === fold(area));
function published(s: CalendarState, now: number) {
  const at = iso(now);
  const events = new Map(s.events.map((e) => [e.id, e]));
  return s.services.flatMap((listing) => {
    const e = events.get(listing.eventTypeId);
    if (
      !e ||
      e.options ||
      e.hidden ||
      !e.enabled ||
      e.consumed ||
      (e.expiresAt && e.expiresAt <= at)
    )
      return [];
    if (e.to && e.to < dateIn(now, zoneFor(s, e))) return [];
    return [{ listing, e }];
  });
}
function catalog(rows: Entry[]): LocalDirectory {
  const inPerson = rows.filter(({ listing }) => !listing.online);
  return {
    total: rows.length,
    online: rows.length - inPerson.length,
    areas: unique(inPerson.map((r) => r.listing.city)),
    neighborhoods: unique(inPerson.map((r) => r.listing.neighborhood)),
    categories: categories
      .map((id) => ({ id, count: rows.filter((r) => r.listing.category === id).length }))
      .filter((c) => c.count),
  };
}
function card(s: CalendarState, entry: Entry, req: Call): Card {
  const { e, listing: l } = entry;
  const root = req.origin ?? "https://anveio.com";
  const path = prefix + "/discover/" + l.id;
  return {
    title: l.headline || e.title,
    service: e.title,
    description: l.description || e.description,
    listingId: l.id,
    provider: e.organizerName ?? s.teams.find((t) => t.id === e.teamId)?.name ?? s.profile.name,
    username: linkOwner(e, s),
    currency: "USD",
    price: dollars(l.priceInCents),
    priceInCents: l.priceInCents,
    newClientDiscountPercent: l.newClientDiscountPercent,
    verified: false,
    rating: null,
    reviewCount: 0,
    category: l.category,
    subcategory: l.subcategory || null,
    online: l.online,
    city: l.city || null,
    neighborhood: l.neighborhood || null,
    durationMinutes: e.lengthInMinutes,
    timeZone: zoneFor(s, e),
    path,
    pageUrl: root + path,
    bookingUrl: root + publicPath(e, s) + "?via=discover&listing=" + l.id,
  };
}

function options(req: Call) {
  const q = req.q;
  const zone = parse(zoneSchema, q.get("timeZone") ?? "UTC");
  const when = q.has("availableWithin")
    ? parse(v.picklist(timeFrames), q.get("availableWithin"))
    : undefined;
  const part = q.has("partOfDay") ? parse(v.picklist(dayParts), q.get("partOfDay")) : undefined;
  const date = dateIn(req.now, zone);
  const first = when === "tomorrow" ? dayAt(date, 1) : date;
  const through = !when
    ? dayAt(date, 6)
    : when === "this_week"
      ? dayAt(date, (7 - dayIndex(date)) % 7)
      : first;
  return { zone, first, through, part, required: !!(part || when) };
}
function openSlot(s: CalendarState, e: EventType, req: Call, window: ReturnType<typeof options>) {
  const { zone, first, through, part } = window;
  // Request only the first matching slot per visitor date. The event's first-
  // only policy and team assignments are still applied in the host's zone.
  const next = candidates(s, e, req.now, dayAt(first, -2), dayAt(through, 2), e.lengthInMinutes, {
    display: { zone, from: first, to: through, start: req.now, end: Infinity, daily: true },
    accept: ({ start }) => {
      if (!part) return true;
      const time = wall(start, zone).time;
      return part === "morning"
        ? time < "12:00"
        : part === "afternoon"
          ? time >= "12:00" && time < "17:00"
          : time >= "17:00";
    },
  })[0]?.start;
  const local = next ? wall(next, zone) : null;
  return {
    nextAvailableChecked: true,
    nextAvailableSlot: next ?? null,
    nextAvailableSlotLocal: local ? local.date + "T" + local.time : null,
    nextAvailableSlotTimeZone: zone,
  };
}
function flag(q: URLSearchParams, name: string) {
  return parse(v.picklist(["true", "false"]), q.get(name) ?? "false") === "true";
}
function lookup(s: CalendarState, entries: Entry[], req: Call) {
  const ids = parse(v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(50)), [
    ...new Set(req.q.getAll("ids").flatMap((q) => q.split(","))),
  ]);
  const next = flag(req.q, "includeNextAvailable");
  const window = options(req);
  const listings: Card[] = [],
    notFoundListingIds: string[] = [];
  for (const id of ids) {
    const entry = entries.find((r) => r.listing.id === id);
    if (!entry) {
      notFoundListingIds.push(id);
      continue;
    }
    const slot =
      next && listings.length < 10
        ? openSlot(s, entry.e, req, window)
        : { nextAvailableChecked: false };
    listings.push({ ...card(s, entry, req), ...slot });
  }
  return { listings, notFoundListingIds };
}
function search(s: CalendarState, entries: Entry[], req: Call): Results {
  const { q } = req;
  const text = (name: string, limit = 100) => parse(line(limit, 0), q.get(name) ?? "");
  const price = parse(
    v.pipe(v.number(), v.minValue(0), v.maxValue(1000000)),
    Number(q.get("maximumPrice") ?? 1000000),
  );
  const length = parse(
    v.pipe(v.number(), v.minValue(1), v.maxValue(1440)),
    Number(q.get("maximumDurationMinutes") ?? 1440),
  );
  const category = q.has("category") ? parse(v.picklist(categories), q.get("category")) : null;
  const subcategory = text("subcategory", 64);
  const query = text("query");
  const terms = [query, text("localQuery")].map(fold).filter(Boolean);
  const online = flag(q, "onlineOnly") || category === "online-services" || category === "saas";
  const neighborhood = text("neighborhood", 80);
  const area = text("area", 80);
  const order = parse(v.picklist(sorts), q.get("sort") ?? "recommended");
  const window = options(req);
  const discounted = flag(q, "discount");
  const result: Results = { totalMatches: 0, results: [], webBusinesses: [] };
  if (!online) {
    if (!fold(area)) return { ...result, areaNeeded: true };
    result.searchedArea = area;
    result.areaSource = "named";
    if (!entries.some(({ listing: l }) => !l.online && areaMatches(l, area)))
      return { ...result, areaNeeded: true, areaNotFound: true };
  }
  const choices = entries.filter(
    ({ listing: l, e }) =>
      (!category || category === l.category) &&
      (online ? l.online : !l.online && areaMatches(l, area)) &&
      (!q.has("maximumPrice") ||
        (l.priceInCents !== null && l.priceInCents <= Math.round(price * 100))) &&
      (!discounted || !!l.newClientDiscountPercent) &&
      e.lengthInMinutes <= length,
  );
  function matches(entry: Entry) {
    const { e, listing: l } = entry;
    const target = fold(
      [
        e.title,
        l.headline,
        l.description || e.description,
        categoryNames[l.category],
        l.subcategory,
        card(s, entry, req).provider,
      ].join(" "),
    );
    return (
      (!subcategory || subcategory === l.subcategory) &&
      (!terms.length || terms.some((term) => term.split(" ").every((t) => target.includes(t))))
    );
  }
  let matched = choices.filter(matches);
  if (neighborhood && !online) {
    const local = matched.filter((r) => fold(r.listing.neighborhood) === fold(neighborhood));
    if (local.length) matched = local;
    else result.widenedFrom = neighborhood;
  }
  if (!matched.length && choices.length && category && (terms.length || subcategory)) {
    result.broadenedFrom = { query, subcategory };
    matched = choices;
  }
  const list: Card[] = [];
  for (const entry of matched) {
    const slot = openSlot(s, entry.e, req, window);
    if (window.required && !slot.nextAvailableSlot) continue;
    list.push({ ...card(s, entry, req), ...slot });
  }
  const soonest = (a: Card, b: Card) =>
    (a.nextAvailableSlot ?? "z").localeCompare(b.nextAvailableSlot ?? "z");
  const score = (r: Card) =>
    Number(!!r.nextAvailableSlot) * 2 + Number(!!query && fold(r.title).includes(fold(query)));
  list.sort(
    (a, b) =>
      (order === "cheapest"
        ? (a.priceInCents ?? Infinity) - (b.priceInCents ?? Infinity)
        : order === "duration"
          ? a.durationMinutes - b.durationMinutes
          : order === "soonest"
            ? soonest(a, b)
            : score(b) - score(a)) ||
      soonest(a, b) ||
      a.title.localeCompare(b.title) ||
      a.listingId.localeCompare(b.listingId),
  );
  const page = parse(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1000)),
    Number(q.get("page") ?? 1),
  );
  return { ...result, results: list.slice((page - 1) * 24, page * 24), totalMatches: list.length };
}

function matched(entries: Entry[], demand: Omit<Demand, "id" | "createdAt" | "expiresAt">) {
  return entries.filter(
    ({ listing: l, e }) =>
      (l.online || areaMatches(l, demand.searchedArea)) &&
      l.category === demand.category &&
      (!demand.subcategory || demand.subcategory === l.subcategory) &&
      fold(demand.service)
        .split(" ")
        .every((v) =>
          fold(
            [l.headline, e.title, l.description || e.description, l.subcategory].join(" "),
          ).includes(v),
        ),
  );
}
function requests(s: CalendarState, entries: Entry[], req: Call) {
  const { method, now, parts, body } = req;
  const id = parts[2];
  const live = s.serviceRequests.filter((r) => r.expiresAt > iso(now));
  if (!id && method === "GET")
    return live.map((r) => ({ ...r, matches: matched(entries, r).map((e) => card(s, e, req)) }));
  if (id && method === "DELETE") {
    const old = requireValue(s.serviceRequests.find((r) => r.id === id));
    s.serviceRequests = s.serviceRequests.filter((r) => r !== old);
    return { id };
  }
  if (id || method !== "POST") return unknown();
  const demand = parse(demandSchema, body);
  if (!fold(demand.service)) invalid("Describe the service you need.");
  const existing = live.some(
    (r) =>
      fold(r.service) === fold(demand.service) &&
      r.category === demand.category &&
      r.subcategory === demand.subcategory &&
      fold(r.searchedArea) === fold(demand.searchedArea),
  );
  if (!existing) {
    if (live.length >= 200) invalid("Remove an older search first.");
    s.serviceRequests = [
      ...live,
      {
        ...demand,
        createdAt: iso(now),
        expiresAt: iso(now + 90 * 86400000),
        id: crypto.randomUUID(),
      },
    ];
  }
  return {
    recorded: !existing,
    service: demand.service,
    notify: "local",
    matchedProviders: demand.searchedArea ? "nearby_and_online" : "online_only",
    matches: matched(entries, demand).map((e) => card(s, e, req)),
  };
}
export function unlist(s: CalendarState, eventTypeId: string) {
  const item = s.services.find((l) => l.eventTypeId === eventTypeId);
  if (item) {
    s.services = s.services.filter((l) => l !== item);
    s.serviceFavorites = s.serviceFavorites.filter((f) => f.id !== item.id);
  }
}
function services(s: CalendarState, req: Call) {
  const [, , id] = req.parts;
  const { method, body, now } = req;
  if (!id && method === "GET") return s.services;
  const old = id ? requireValue(s.services.find((l) => l.id === id)) : undefined;
  if (old) {
    checkVersion(req, old.version);
    if (method === "GET") return old;
    if (method === "DELETE") {
      unlist(s, old.eventTypeId);
      return { id };
    }
  }
  if (!((!old && method === "POST") || (old && method === "PATCH"))) return unknown();
  const base = old
    ? (({ id: _id, version: _v, createdAt: _c, updatedAt: _u, ...data }) => data)(old)
    : {};
  const fields = parse(listingSchema, { ...base, ...body });
  if (old && old.eventTypeId !== fields.eventTypeId)
    invalid("Use a new listing to change the service.");
  const e = requireValue(s.events.find((e) => e.id === fields.eventTypeId));
  if (e.options) invalid("A one-off invitation is private.");
  if (
    !old &&
    (!e.enabled ||
      e.hidden ||
      (e.expiresAt && e.expiresAt <= iso(now)) ||
      (e.to && e.to < dateIn(now, zoneFor(s, e))))
  )
    invalid("Use an active, visible link.");
  if (!old && s.services.some((x) => x.eventTypeId === e.id))
    conflict("This link is already listed.");
  if (!old && s.services.length >= 200) invalid("This workspace is limited to 200 services.");
  if (fields.online) {
    fields.city = "";
    fields.neighborhood = "";
    fields.postalCode = "";
  } else if (!fold(fields.city)) invalid("Enter the city where people can book this service.");
  if (!fields.online && ["saas", "online-services"].includes(fields.category))
    invalid("Choose an online service or another category.");
  if (fields.newClientDiscountPercent && !fields.priceInCents)
    invalid("Set a price to display an offer.");
  const service: Service = {
    ...fields,
    id: old?.id ?? crypto.randomUUID(),
    version: (old?.version ?? 0) + 1,
    createdAt: old?.createdAt ?? iso(now),
    updatedAt: iso(now),
  };
  if (old) s.services[s.services.indexOf(old)] = service;
  else s.services.push(service);
  return service;
}
export function directory(s: CalendarState, req: Call, owner: boolean) {
  const [, section, id, extra] = req.parts;
  const entries = published(s, req.now);
  const { method } = req;
  if (extra) return unknown();
  if (section === "catalog" && !id && method === "GET") return catalog(entries);
  if (section === "listings" && method === "GET") {
    if (!id) return lookup(s, entries, req);
    if (id === "search") return search(s, entries, req);
    if (id === "provider") {
      const key = parse(idSchema, req.q.get("listingId"));
      const current = requireValue(entries.find((row) => row.listing.id === key));
      const zone = options(req);
      return entries
        .filter((row) => (row.e.teamId ?? null) === (current.e.teamId ?? null))
        .map((row) => ({ ...card(s, row, req), ...openSlot(s, row.e, req, zone) }));
    }
  }
  if (!owner) fail(401, "unauthorized", "Organizer access is required.");
  if (section === "services") return services(s, req);
  if (section === "service-requests") return requests(s, entries, req);
  if (section === "favorites") {
    if (!id && method === "GET") {
      const favorites = s.serviceFavorites.flatMap((f) => {
        const entry = entries.find((e) => e.listing.id === f.id);
        return entry ? [card(s, entry, req)] : [];
      });
      return { favorites };
    }
    if (id && method === "PUT") {
      requireValue(entries.find((e) => e.listing.id === id));
      if (!s.serviceFavorites.some((f) => f.id === id))
        s.serviceFavorites.push({ id, createdAt: iso(req.now) });
      return { listingId: id, saved: true };
    }
    if (id && method === "DELETE") {
      s.serviceFavorites = s.serviceFavorites.filter((f) => f.id !== id);
      return { listingId: id, saved: false };
    }
  }
  return unknown();
}
export function serviceQuote(
  s: CalendarState,
  eventTypeId: string,
  listingId: string,
  now: number,
) {
  const { listing } = requireValue(
    published(s, now).find((row) => row.e.id === eventTypeId && row.listing.id === listingId),
  );
  return {
    listingId,
    version: listing.version,
    priceInCents: listing.priceInCents,
    newClientDiscountPercent: listing.newClientDiscountPercent,
  };
}
