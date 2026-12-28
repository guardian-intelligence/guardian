import { useCallback, useEffect, useRef, useState } from "react";
import type { ReportQuery } from "./reportView";
import type { BookingSearch } from "./bookingViews";
import { apiBase, type LinkQuery, type Away } from "./model";

export type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE" | "PUT";
  body?: unknown;
  guest?: string | undefined;
  owner?: boolean;
  access?: string;
  recipientCount?: number;
  timeOffReview?: string | undefined;
  routing?: string | undefined;
  key?: string | undefined;
  reservation?: string | undefined;
  holdVersion?: number | undefined;
  version?: number | string | undefined;
  signal?: AbortSignal;
};
export class RequestError extends Error {
  status: number;
  code?: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers({ accept: "application/json" });
  if (options.timeOffReview !== undefined)
    headers.set("x-anveio-time-off-review", options.timeOffReview);
  if (options.recipientCount !== undefined)
    headers.set("x-anveio-recipient-count", String(options.recipientCount));
  if (options.owner) headers.set("x-anveio-workspace", local() ? "local" : "owner");
  if (options.access !== undefined) {
    if (
      path !== "session" ||
      options.method !== "POST" ||
      !options.owner ||
      location.protocol !== "https:" ||
      local()
    )
      throw new Error("Open the secure organizer page.");
    headers.set("authorization", "Bearer " + options.access);
  }
  if (options.guest)
    headers.set(
      path === "proposal" || path.startsWith("proposal/")
        ? "x-anveio-proposal"
        : path === "rsvp" || path.startsWith("rsvp/")
          ? "x-anveio-registration"
          : path.startsWith("sequence-booking") || path.startsWith("event-type-sequences/")
            ? "x-anveio-sequence"
            : "x-anveio-booking",
      options.guest,
    );
  if (options.routing) headers.set("x-anveio-routing", options.routing);
  if (options.reservation) headers.set("x-anveio-reservation", options.reservation);
  if (options.holdVersion !== undefined)
    headers.set("x-anveio-hold-version", String(options.holdVersion));
  if (options.key) headers.set("idempotency-key", options.key);
  if (options.version !== undefined) headers.set("if-match", String(options.version));
  const form = options.body instanceof FormData ? options.body : undefined;
  if (options.body !== undefined && !form) headers.set("content-type", "application/json");
  const method = options.method ?? (options.body === undefined ? "GET" : "POST");
  // Keep the deadline through response.json(). A successful status line
  // alone doesn't tell the guest whether the booking was saved.
  const clock = new AbortController();
  const cancel = () => clock.abort(options.signal?.reason);
  if (options.signal?.aborted) throw options.signal.reason;
  options.signal?.addEventListener("abort", cancel, { once: true });
  // Finish reads before the next status refresh. Give uploads more time.
  const delay = form ? 60000 : method === "GET" ? 12000 : 20000;
  const deadline = setTimeout(
    () =>
      clock.abort(
        new RequestError(
          408,
          method === "GET"
            ? "The calendar took too long to respond. Check your connection and try again."
            : "We didn’t receive a reply. Check the calendar before trying again.",
          "request_timeout",
        ),
      ),
    delay,
  );
  try {
    const res = await fetch(apiBase + "/" + path, {
      method,
      headers,
      ...(options.body !== undefined ? { body: form ?? JSON.stringify(options.body) } : {}),
      signal: clock.signal,
      mode: "same-origin",
      redirect: "error",
      credentials: options.owner ? "same-origin" : "omit",
      cache: "no-store",
      // Same-origin mode plus no-referrer can turn a POST Origin into "null"
      // in WebKit and Firefox. Send only the site origin on mutations. Never
      // disclose the surrounding invitation path, query or private receipt.
      referrerPolicy: method === "GET" ? "no-referrer" : "strict-origin",
    });
    if (
      options.owner &&
      res.status === 401 &&
      !local() &&
      path !== "session" &&
      !path.startsWith("session?")
    )
      window.dispatchEvent(new Event("anveio.calendar.session"));
    if (res.status === 204 && method === "DELETE" && path === "me/booking-limits")
      return undefined as T;
    const json = await res.json().catch(() => null);
    clock.signal.throwIfAborted();
    if (!res.ok || json?.status !== "success" || (options.key && json.data == null))
      throw new RequestError(
        res.status,
        json?.error?.message ?? "Calendar could not complete the request.",
        json?.error?.code,
      );
    return json.data as T;
  } catch (error) {
    if (clock.signal.aborted) throw clock.signal.reason;
    throw error;
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener("abort", cancel);
  }
}
export function manage<T>(
  path: string,
  body: unknown = {},
  method: RequestOptions["method"] = "POST",
  version?: number,
) {
  return api<T>(path, { owner: true, method, body, version });
}
export function useData<T>(
  request:
    | string
    | { path: "workspace/search"; body: { search: string } }
    | { path: "workspace/links"; body: LinkQuery }
    | { path: "workspace/bookings"; body: BookingSearch }
    | { path: "workspace/insights"; body: ReportQuery }
    | { path: "workspace/time-off"; body: Pick<Away, "scheduleId" | "start" | "end"> },
  owner = false,
  guest?: string,
  routing?: string,
  keepOnDisconnect = false,
  // Refresh an open detail when its parent snapshot changes, without unmounting its draft.
  snapshot?: object,
) {
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((x) => x + 1), []);
  const pending = useRef<AbortController | null>(null);
  const stop = useCallback(() => pending.current?.abort(), []);
  const path = typeof request === "string" ? request : request.path;
  const payload = typeof request === "string" ? "" : JSON.stringify(request.body);
  const resource = JSON.stringify([path, guest, routing, payload]);
  const [state, set] = useState<{
    resource: string;
    data?: T;
    error?: string;
    code?: number | undefined;
  }>({ resource: "" });
  useEffect(() => {
    if (!path) {
      // A dismissed editor or modal must not briefly show a previous response when reopened.
      set((prev) => (prev.resource ? { resource: "" } : prev));
      return;
    }
    const abort = new AbortController();
    pending.current = abort;
    api<T>(path, {
      owner,
      guest,
      routing,
      signal: abort.signal,
      ...(payload ? { body: JSON.parse(payload) } : {}),
    })
      .then((data) => {
        if (!abort.signal.aborted) set({ resource, data });
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted)
          set((prev) =>
            keepOnDisconnect && prev.resource === resource && ambiguousSave(e)
              ? { ...prev, error: message(e) }
              : {
                  resource,
                  error: message(e),
                  code: e instanceof RequestError ? e.status : undefined,
                },
          );
      });
    return () => abort.abort();
  }, [path, payload, guest, routing, resource, tick, owner, keepOnDisconnect, snapshot]);
  function invalidate() {
    stop();
    set({ resource: "" });
    refresh();
  }
  function replace(data: T) {
    // Use the authoritative reply to a confirmed edit immediately. Do
    // not allow an earlier poll to replace it afterwards.
    stop();
    set({ resource, data });
  }
  return {
    replace,
    invalidate,
    data: state.resource === resource ? state.data : undefined,
    error: state.resource === resource ? state.error : undefined,
    code: state.resource === resource ? state.code : undefined,
    refresh,
    stop,
  };
}

export function useLiveChecks(enabled: boolean, refresh: () => void, delay = 30000) {
  useEffect(() => {
    if (!enabled) return;
    function update() {
      if (document.visibilityState === "visible") refresh();
    }
    const timer = delay ? setInterval(update, delay) : undefined;
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
    };
  }, [enabled, refresh, delay]);
}
export function useTask() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { pending, error, run, setError };
}
export function absolute(path: string) {
  return new URL(path, location.origin).href;
}
export const local = () => location.hostname === "127.0.0.1";

/** Retrying is safe only on endpoints that deduplicate the original save. */
export function ambiguousSave(err: unknown) {
  return (
    !(err instanceof RequestError) || err.status < 400 || err.status === 408 || err.status >= 500
  );
}
export async function saveOnce<T>(
  path:
    | "invites"
    | `invites/${string}`
    | `event-types/${string}/private-links`
    | `event-types/${string}/private-links/${string}`
    | "bookings"
    | `bookings/${"force" | "with-host"}/${string}/${string}/reschedule`
    | "bookings/force/owner"
    | "bookings/with-host/owner"
    | "proposals"
    | "slots/reservations",
  request: RequestOptions & { key: string; body: unknown },
) {
  try {
    return await api<T>(path, request);
  } catch (err) {
    if (
      !request.key ||
      !ambiguousSave(err) ||
      request.signal?.aborted ||
      (err instanceof RequestError && err.code === "calendar_unavailable")
    )
      throw err;
    return api<T>(path, request);
  }
}
