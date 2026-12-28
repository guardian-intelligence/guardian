import { unpaired } from "./clipText";
import { copyRequest } from "./copyActions.server";
import { checkMedia, decodeUpload, decodeProfileImage, maxUpload } from "./eventImages.server";
import {
  googleSession,
  ownerCheck,
  secureCalendarOrigin,
  sessionResponse,
} from "./ownerSession.server";
import { attendeeRoutes, expireOffers, publicEvent } from "./registrations";
import { lostReceipt, saveReceiptProof } from "./receiptRecovery.server";
import { invitationRequest } from "./inviteRequests.server";
import { admin } from "./admin.server";
import { suggestAlternatives } from "./alternatives.server";
import { isWorkspaceQuery } from "./workspace.server";
import { checkVersion, unknown, type Call } from "./request";
import { sequenceRoutes } from "./sequenceBookings.server";
import { publicLink } from "./publicLink.server";
import { slots } from "./slotQuery";
import { publicRouting } from "./routing";
import { directory } from "./discover";
import { movable, moveLocked } from "./model";
import { changeBooking, createBookings, guestView } from "./bookings";
import { reservationRequest } from "./reservations.server";
import { CalendarError, fail, parse, requireValue } from "./errors";
import { eventBy, eventForMove, listing } from "./events";
import { avatarPath, apiBase, idSchema, type CalendarState } from "./model";
import { environment, prune, type Environment } from "./store.server";
import { iso } from "./time";
import { findZones } from "./timezoneSearch";

const headers = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
};
async function readBytes(request: Request, max: number) {
  if (!request.body) return new Uint8Array();

  if (Number(request.headers.get("content-length")) > max)
    fail(413, "too_large", "The request is too large.");
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > max) {
      await reader.cancel();
      fail(413, "too_large", "The request is too large.");
    }
    parts.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}
async function readBody(request: Request, max = 65536): Promise<Record<string, unknown>> {
  const raw = await readBytes(request, max);
  if (!raw.byteLength) return {};
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    fail(415, "content_type", "Use application/json.");
  try {
    const data: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(raw),
      (key: string, value: unknown) => {
        if (unpaired.test(key) || (typeof value === "string" && unpaired.test(value)))
          throw new Error();
        return value;
      },
    );
    if (data && typeof data === "object" && !Array.isArray(data))
      return data as Record<string, unknown>;
  } catch {
    /* report one stable error, never echo user data */
  }
  return fail(400, "json", "Expected a JSON object.");
}
import { settlePreviews } from "./messagePreviews.server";
import { proposalRoutes } from "./proposals.server";
function dispatch(s: CalendarState, req: Call, isOwner: boolean): unknown {
  const { parts, method, headers, body, now } = req;
  const [kind, id, op, extra] = parts;
  const get = method === "GET",
    post = method === "POST";
  if (kind === "proposal" || kind === "proposals") return proposalRoutes(s, req, isOwner);
  if (kind === "event-type-sequences" || kind === "sequence-booking") return sequenceRoutes(s, req);
  if (kind === "discover") return directory(s, req, isOwner);
  if (kind === "r") return publicRouting(s, req);
  if (kind === "e" || kind === "rsvp") return attendeeRoutes(s, req);
  if (kind === "upcoming" && get && id && !op) {
    const team = s.teams.find((t) => t.slug === id);
    if (!team && id !== s.profile.username) return unknown();
    return s.gatherings
      .filter(
        (e) =>
          e.state === "published" &&
          e.teamId === team?.id &&
          e.visibility === "PUBLIC" &&
          e.sessions.some((x) => !x.cancelledAt && x.endTime > iso(now)),
      )
      .map((e) => publicEvent(s, e, now));
  }
  if (kind === "timezones" && get && !id) return findZones(req.q);
  if (kind === "i" && id && op === "alternatives" && !extra && post)
    return suggestAlternatives(s, req, id);
  if (kind === "i" && id && op === "receipt" && !extra && get) return lostReceipt(s, req, id);
  if ((kind === "public" || kind === "i") && get)
    return publicLink(s, parts, now, req.q.get("listing"));
  if (kind === "slots" && !id && get) return slots(s, req, { owner: isOwner });
  if (
    kind === "slots" &&
    id === "reservations" &&
    (!extra || (extra === "series" && parts.length === 4 && (get || method === "PATCH")))
  )
    return reservationRequest(s, req, op, isOwner);
  if (kind === "bookings" && post && !id) {
    const key = headers.get("idempotency-key");
    // A replay cannot opt an earlier booking into receipt recovery.
    const protect =
      !isOwner &&
      !!key &&
      headers.has("x-anveio-reservation") &&
      !s.requests.some((row) => row.key === key);
    const bookings = createBookings(s, body, now, key, { fromGuest: !isOwner });
    if (protect) saveReceiptProof(s, req, bookings);
    const data = isOwner ? bookings : bookings.map((b) => guestView(s, b, now));
    return data.length === 1 ? data[0] : data;
  }
  if (kind === "guest" && id === "series" && !op && get) {
    const tokens = (headers.get("x-anveio-booking") ?? "").split(",");
    if (tokens.length < 2 || tokens.length > 52 || new Set(tokens).size !== tokens.length)
      return fail(422, "invalid", "Supply separate receipts for two to 52 dates.");
    const ordered = tokens.map((token) => parse(idSchema, token));
    const required = new Set(ordered);
    const rows = new Map(
      s.bookings.filter((b) => required.has(b.receiptId)).map((b) => [b.receiptId, b]),
    );
    const series = rows.get(ordered[0]!)?.seriesId;
    if (
      !series ||
      rows.size !== tokens.length ||
      [...rows.values()].some((b) => b.seriesId !== series)
    )
      return fail(404, "not_found", "This list of meetings could not be verified.");
    return ordered.map((key) => {
      const { uid, calendarTitle, description, start, end, location, status, updatedAt, version } =
        guestView(s, rows.get(key)!, now);
      return {
        uid,
        title: calendarTitle,
        description,
        start,
        end,
        location,
        status,
        updatedAt,
        version,
      };
    });
  }
  if (kind === "guest" && !op) {
    const uid = parse(idSchema, headers.get("x-anveio-booking"));
    const b = requireValue(s.bookings.find((b) => b.receiptId === uid));
    checkVersion(req, b.version);
    if (!id && get) return guestView(s, b, now);
    if (id === "options" && get) {
      const { e } = eventBy(s, { eventTypeId: b.eventTypeId }, now, true);
      if (!movable(b, now, e)) fail(410, "closed", "This booking cannot be moved.");
      if (moveLocked(b, e, now)) fail(403, "disabled", "Contact the host to change this booking.");
      const info = listing(s, eventForMove(e, b), now, undefined, b.uid);
      info.location = guestView(s, b, now).location;
      return b.privateLinkId
        ? { ...info, id: b.privateLinkId, username: "", slug: "", privateLinkId: b.privateLinkId }
        : info;
    }
    if (id && post) return guestView(s, changeBooking(s, b, id, body, now, false), now);
    return unknown();
  }
  if (!isOwner) fail(401, "unauthorized", "Organizer access is required.");
  if (
    (kind === "invites" &&
      !op &&
      ((post && !id) || (method === "PATCH" && id) || (get && id === "recovery"))) ||
    (kind === "event-types" &&
      op === "private-links" &&
      ((post && !extra) || (method === "PATCH" && extra && parts.length === 4)))
  )
    return invitationRequest(s, req, () => admin(s, req));
  return admin(s, req);
}
export async function handleCalendar(request: Request, override?: Environment) {
  try {
    const url = new URL(request.url),
      method = request.method;
    const env = override ?? (await environment());
    if (!env) fail(503, "unconfigured", "Anveio Calendar is not configured here.");
    // Kubelet checks storage without a cookie, forwarded headers or an identity.
    if (env.tenantRoot && method === "GET" && url.pathname === apiBase + "/health") {
      await env.store.run("snapshot", (state) => state.profile.username);
      return Response.json({ status: "success", data: { ready: true } }, { headers });
    }
    if (env.google && method === "GET" && url.pathname === apiBase + "/google/callback") {
      try {
        return await googleSession(request, env, headers);
      } catch {
        return new Response(null, {
          status: 303,
          headers: { ...headers, location: "/calendar?signin=failed" },
        });
      }
    }
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    const description = method === "GET" && url.pathname === apiBase + "/openapi.json";
    if (
      (env.tenantRoot && !secureCalendarOrigin(request, env)) ||
      (origin && origin !== env.origin) ||
      (site && site !== "same-origin" && site !== "none" && !description) ||
      (env.local &&
        (url.origin !== env.origin ||
          (request.headers.has("host") && request.headers.get("host") !== url.host)))
    )
      fail(403, "origin", "Use the calendar’s own origin.");
    // This static document is safe to open via a link from another site.
    // It never reads organizer or attendee state, even with a session cookie.
    if (description) {
      const { apiDescription } = await import("./apiDescription.server");
      return new Response(apiDescription(env), {
        headers: {
          ...headers,
          "content-type": "application/json; charset=utf-8",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    }
    if (!url.pathname.startsWith(apiBase + "/")) return unknown();
    const parts = url.pathname
      .slice(apiBase.length + 1)
      .replace(/\/$/, "")
      .split("/");
    if (parts.some((segment) => !/^[-\w.]+$/.test(segment))) return unknown();
    if (parts[0] === "session" && parts.length === 1)
      return await sessionResponse(request, env, headers);
    if (env.google && method === "GET" && url.pathname === apiBase + "/google/start")
      return env.google.start(headers);
    const access = ownerCheck(request, env);
    if (env.google && method === "GET" && url.pathname === apiBase + "/google/status") {
      await env.store.run("snapshot", (s) => {
        if (!access(s, Date.now())) fail(401, "unauthorized", "Sign in first.");
      });
      return Response.json(
        { status: "success", data: { connected: true, syncHealthy: env.google.status() } },
        { headers },
      );
    }
    if (
      method === "GET" &&
      (parts[0] === "event-media" || parts[0] === "profile-images") &&
      parts.length === 2
    ) {
      const id = parse(idSchema, parts[1]);
      if (parts[0] === "profile-images") {
        await env.store.run("snapshot", (s) => {
          if (
            s.profile.avatarUrl !== avatarPath(id) ||
            !s.profileImages.some((row) => row.id === id)
          )
            return unknown();
        });
      } else
        await env.store.run(false, (s) => checkMedia(s, id, access(s, env.now?.() ?? Date.now())));
      const image = requireValue(await env.store.media(id));
      return new Response(new Uint8Array(image), {
        headers: {
          ...headers,
          "content-type": "image/webp",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    }
    const kind =
      parts[2] === "cover-image" ? "cover" : parts[2] === "person-avatar" ? "avatar" : undefined;
    let upload: Call["upload"];
    if (kind && parts[0] === "events" && parts.length === 3 && method === "POST") {
      await env.store.run(false, (s) => {
        if (!access(s, env.now?.() ?? Date.now()))
          fail(401, "unauthorized", "Organizer access is required.");
        checkVersion(
          { headers: request.headers },
          requireValue(s.gatherings.find((x) => x.id === parts[1])).version,
        );
      });
      upload = await decodeUpload(
        request.headers.get("content-type") ?? "",
        await readBytes(request, maxUpload(kind) + 8192),
        kind,
      );
    }
    const importing =
      parts[0] === "calendars" &&
      parts[1] === "ics-feed" &&
      parts[2] === "save" &&
      (await env.store.run(false, (s) => access(s, env.now?.() ?? Date.now())));
    const body = upload ? {} : await readBody(request, importing ? 3 * 1024 * 1024 : 65536);
    // Verify access before spending time on image decoding. The transaction
    // below checks access again and compares the previous public image.
    if (
      parts.length === 1 &&
      parts[0] === "me" &&
      method === "PATCH" &&
      typeof body.avatarUrl === "string" &&
      body.avatarUrl.startsWith("data:")
    ) {
      await env.store.run("snapshot", (s) => {
        if (!access(s, env.now?.() ?? Date.now()))
          fail(401, "unauthorized", "Organizer access is required.");
      });
      upload = await decodeProfileImage(body.avatarUrl);
      body.avatarUrl = avatarPath(upload.id);
    }
    if (parts[0] === "calendars" && parts[1] === "google" && parts[2] === "copies") {
      const data = await copyRequest(env, access, {
        parts,
        method,
        headers: request.headers,
        body,
      });
      return Response.json({ status: "success", data }, { headers });
    }
    // Search terms and draft dates stay in the body of a private read.
    // Use the same immutable snapshot and owner check as GET workspace.
    const write = method !== "GET" && !(method === "POST" && isWorkspaceQuery(parts));
    // These reads never project registration waitlists or modify stored
    // objects. Keep fixed-event projections on disposable copies.
    const pure =
      !write &&
      ["workspace", "me", "i", "invites", "guest", "public", "slots", "timezones"].includes(
        parts[0] ?? "",
      );
    const result = await env.store.run(
      pure ? "snapshot" : write,
      (s) => {
        const now = env.now?.() ?? Date.now();
        const isOwner = access(s, now);
        if (!isOwner && (upload || request.headers.get("x-anveio-workspace") === "owner"))
          fail(401, "unauthorized", "Sign in again to continue.");
        if (write) prune(s, now);
        if (!pure) expireOffers(s, now);
        if (write || parts[0] === "events") settlePreviews(s, now);
        return dispatch(
          s,
          {
            parts,
            now,
            method,
            body,
            origin: env.origin,
            privateCopies: !!env.copies,
            ...(env.google ? { googleSync: env.google.status() } : {}),
            ...(upload ? { upload } : {}),
            q: url.searchParams,
            headers: request.headers,
          },
          isOwner,
        );
      },
      upload,
    );
    if (method === "DELETE" && parts.join("/") === "me/booking-limits")
      return new Response(null, { status: 204, headers });
    const payload =
      result && typeof result === "object" && "pagination" in result ? result : { data: result };
    return Response.json(
      { status: "success", ...payload },
      {
        headers,
        status:
          method === "POST" &&
          ((parts.length === 3 &&
            ((parts[0] === "event-types" && parts[2] === "private-links") ||
              (parts[0] === "bookings" &&
                (parts[2] === "reschedule" ||
                  parts[1] === "with-host" ||
                  parts[1] === "force")))) ||
            (parts.length === 5 &&
              parts[0] === "bookings" &&
              (parts[1] === "with-host" || parts[1] === "force") &&
              parts[4] === "reschedule") ||
            (parts[0] === "event-type-sequences" && parts[2] === "bookings") ||
            (["teams", "organizations"].includes(parts[0] ?? "") &&
              [
                "teams",
                "event-types",
                "booking-limit-pools",
                "event-type-sequences",
                "ooo",
                "private-links",
                "webhooks",
              ].includes(parts.at(-1) ?? "")) ||
            [
              "bookings",
              "proposals",
              "invites",
              "events",
              "calendars",
              "saved-views",
              "routing-forms",
              "workflows",
              "webhooks",
              "contacts",
              "contacts/tags",
              "event-types",
              "schedules",
              "hosts",
              "busy",
              "slots/reservations",
              "me/ooo",
              "me/travel-schedules",
            ].includes(parts.join("/")))
            ? 201
            : 200,
      },
    );
  } catch (error) {
    const e =
      error instanceof CalendarError
        ? error
        : new CalendarError(503, "unavailable", "Calendar is temporarily unavailable. Try again.");
    if (!(error instanceof CalendarError))
      console.error("Calendar request failed", error instanceof Error ? error.name : "unknown");
    return Response.json(
      { status: "error", error: { code: e.code, message: e.message, details: e.details } },
      { status: e.status, headers },
    );
  }
}
