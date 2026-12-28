import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { fail } from "./errors";
import { apiBase, type CalendarState } from "./model";
import type { Environment } from "./store.server";
import { iso, MINUTE } from "./time";

// The cookie has no Domain attribute. Restrict its path so other applications
// on anveio.com never receive it on ordinary page and asset requests.
const cookieName = "__Secure-anveio-calendar";
const lifetime = 8 * 60 * MINUTE;
const idle = 30 * MINUTE;
export type OwnerSession = { id: string; expiresAt: string; idleUntil: string };
export const validSession = (item: OwnerSession, now: number) =>
  item.expiresAt > iso(now) && item.idleUntil > iso(now);

function bearer(request: Request, env: Environment) {
  const value = /^Bearer ([\w.~-]{32,512})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  return (
    !!value &&
    !!env.organizerHash &&
    timingSafeEqual(
      createHash("sha256").update(value).digest(),
      Buffer.from(env.organizerHash, "hex"),
    )
  );
}
// Rotation of the configured owner credential invalidates browser sessions.
// Only the digest is stored. The raw session reference never enters JSON.
function digest(raw: string, env: Environment) {
  return createHash("sha256").update(env.organizerHash!).update(":").update(raw).digest("hex");
}
// Only the dedicated service runs behind tenant-root's TLS-terminating,
// authenticated ingress. Its network policy restricts ingress to the hosts.
// Never derive the public host from client-controlled forwarding headers.
export function secureCalendarOrigin(request: Request, env: Environment) {
  const url = new URL(request.url);
  if (!env.tenantRoot) return url.protocol === "https:" && url.origin === env.origin;
  const h = request.headers;
  return (
    env.origin === "https://anveio.com" &&
    (url.origin === "http://anveio.com" || url.origin === env.origin) &&
    h.get("host") === "anveio.com" &&
    h.get("x-forwarded-proto") === "https" &&
    (!h.has("x-forwarded-host") || h.get("x-forwarded-host") === "anveio.com") &&
    (!h.has("x-forwarded-port") || h.get("x-forwarded-port") === "443")
  );
}
function browserId(request: Request, env: Environment) {
  if (env.local || !env.organizerHash || request.headers.get("x-anveio-workspace") !== "owner")
    return undefined;
  if (
    !secureCalendarOrigin(request, env) ||
    (request.method !== "GET" && request.headers.get("origin") !== env.origin)
  )
    fail(403, "origin", "Use the calendar’s own secure origin.");
  const values = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .filter((item) => item.startsWith(cookieName + "="));
  if (values?.length !== 1) return undefined;
  const raw = values[0]!.slice(cookieName.length + 1);
  return /^[\w-]{43}$/.test(raw) ? digest(raw, env) : undefined;
}

export function ownerCheck(request: Request, env: Environment) {
  const marker = request.headers.get("x-anveio-workspace");
  if (env.local) {
    const allowed = marker === "local" && !request.headers.has("authorization");
    return () => allowed;
  }
  if (request.headers.has("authorization")) {
    const allowed = bearer(request, env);
    return () => allowed;
  }
  // A browser must ask for the owner view explicitly. Public booking forms
  // and API calls remain guest-scoped even when the same browser is signed in.
  const id = browserId(request, env);
  return (s: CalendarState, now: number) =>
    !!id && s.ownerSessions.some((entry) => entry.id === id && validSession(entry, now));
}
function cookie(value: string) {
  return (
    cookieName +
    "=" +
    value +
    "; Path=" +
    apiBase +
    "; Max-Age=" +
    (value ? lifetime / 1000 : 0) +
    "; Secure; HttpOnly; SameSite=Strict"
  );
}
function state(entry?: OwnerSession) {
  if (!entry) return { authenticated: false };
  return { authenticated: true, expiresAt: entry.expiresAt, idleUntil: entry.idleUntil };
}
export async function sessionResponse(request: Request, env: Environment, defaults: HeadersInit) {
  const { method, headers } = request;
  if (env.local || !env.organizerHash || !["GET", "POST", "PUT", "DELETE"].includes(method))
    fail(404, "not_found", "This endpoint does not exist.");
  if (headers.get("x-anveio-workspace") !== "owner") fail(403, "origin", "Use the organizer page.");
  const prior = browserId(request, env);
  if (method === "POST" ? !bearer(request, env) : headers.has("authorization"))
    fail(401, "unauthorized", "Check the organizer access token.");
  return sessionResult(method, prior, env, defaults);
}
export async function googleSession(request: Request, env: Environment, defaults: HeadersInit) {
  if (!env.google || !env.tenantRoot || !env.organizerHash || !secureCalendarOrigin(request, env))
    fail(403, "origin", "Use the secure calendar.");
  await env.google.authorize(request);
  const response = await sessionResult("POST", undefined, env, defaults);
  const headers = new Headers(response.headers);
  headers.set("location", "/calendar");
  return new Response(null, { status: 303, headers });
}
async function sessionResult(
  method: string,
  prior: string | undefined,
  env: Environment,
  defaults: HeadersInit,
) {
  const outgoing = new Headers(defaults);
  const result = await env.store.run(method === "GET" ? "snapshot" : true, (s) => {
    const now = env.now?.() ?? Date.now();
    const current = s.ownerSessions.find((x) => x.id === prior && validSession(x, now));
    if (method === "GET")
      return env.google && !current ? { ...state(), googleSignIn: true } : state(current);
    s.ownerSessions = s.ownerSessions.filter((x) => validSession(x, now));
    if (method === "PUT") {
      if (!current) fail(401, "unauthorized", "Sign in again to continue.");
      current.idleUntil = iso(Math.min(now + idle, Date.parse(current.expiresAt)));
      return state(current);
    }
    s.ownerSessions = s.ownerSessions.filter((x) => x.id !== prior);
    if (method === "DELETE") {
      outgoing.set("set-cookie", cookie(""));
      return state();
    }
    const raw = randomBytes(32).toString("base64url");
    const entry = {
      id: digest(raw, env),
      expiresAt: iso(now + lifetime),
      idleUntil: iso(now + idle),
    };
    s.ownerSessions.sort((a, b) => b.expiresAt.localeCompare(a.expiresAt));
    s.ownerSessions = [entry, ...s.ownerSessions.slice(0, 4)];
    outgoing.set("set-cookie", cookie(raw));
    return state(entry);
  });
  return Response.json({ status: "success", data: result }, { headers: outgoing });
}
