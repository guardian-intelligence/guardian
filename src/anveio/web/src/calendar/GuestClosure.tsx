import { useCallback, useEffect, useRef, useState } from "react";
import type { Listing } from "./model";
import { CalendarX, CalendarClock } from "lucide-react";
import { api, RequestError, useLiveChecks, useTask } from "./client";
import { rememberHold } from "./useReservation";
import { pageAttributes, type PageAppearance } from "./appearance";
import { Brand, ErrorLine } from "./ui";

export type ClosedLink = { reason: string; paused: boolean };
export function closedLink(error: unknown): ClosedLink | undefined {
  if (
    error instanceof RequestError &&
    error.status === 410 &&
    (error.code === "used" || error.code === "expired" || error.code === "closed")
  ) {
    return { reason: error.message, paused: error.code === "closed" };
  }
  return undefined;
}

// Check the public invitation separately from the form. A slow connection,
// a temporary outage or an ordinary refresh must not reset typed answers.
// Stop synchronously on submit. The invitation can close as a result of
// our own write, even before its private receipt arrives.
function unavailable(error: unknown) {
  if (error instanceof RequestError && error.status === 404)
    return { reason: "This invitation is no longer available.", paused: false };
  return closedLink(error);
}

export function useGuestClosure(
  info: Listing,
  ticket: string | undefined,
  close: (status: ClosedLink) => void,
  updated: (latest: Listing) => void,
  checkNow: boolean,
) {
  const id = ticket ? info.id : undefined;
  const inFlight = useRef<AbortController | null>(null);
  const stop = useCallback(() => {
    inFlight.current?.abort();
    inFlight.current = null;
  }, []);
  const refresh = useCallback(() => {
    if (!id || !ticket || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    const signal = controller.signal;
    void api<Listing>("i/" + id, { signal })
      .then(async (next) => {
        if (signal.aborted || next.id !== id || next.version <= info.version) return;
        // A tag edit or releasing the other offered times advances the
        // revision while leaving this guest's reservation intact.
        try {
          await api("slots/reservations/" + ticket, { signal });
        } catch (error) {
          if (!signal.aborted && error instanceof RequestError && error.status === 404) {
            rememberHold(id);
            updated(next);
          }
        }
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        const status = unavailable(e);
        if (status) {
          rememberHold(id);
          close(status);
        }
      })
      .finally(() => {
        if (inFlight.current === controller) inFlight.current = null;
      });
  }, [id, ticket, info.version, close, updated]);
  useEffect(() => stop, [id, stop]);
  useLiveChecks(!!id, refresh, 20000);
  useEffect(() => {
    if (checkNow && id && document.visibilityState === "visible") refresh();
  }, [id, checkNow, refresh]);
  return stop;
}

export function GuestClosure({ info, status }: { info: PageAppearance; status: ClosedLink }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <main className="av-visitor" {...pageAttributes(info)}>
      <section className="av-surface av-empty av-result">
        <CalendarX aria-hidden="true" />
        <h1 ref={heading} tabIndex={-1}>
          This link is closed
        </h1>
        <p role="alert">{status.reason}</p>
        <p>Your selection wasn’t booked. Contact the organizer if you need another time.</p>
        {status.paused && (
          <button type="button" onClick={() => location.reload()}>
            Check link again
          </button>
        )}
      </section>
      <footer>
        <Brand />
      </footer>
    </main>
  );
}

// Only time changes may retain ephemeral answers. Comparing the remaining
// guest-facing data also fails closed for new fields added to the listing.
function formDetails({
  options: _o,
  version: _v,
  firstDay: _f,
  lastDay: _l,
  bookBy: _b,
  ...rest
}: Listing) {
  return JSON.stringify(rest);
}
export function ChangedInvite({
  current,
  next,
  filled,
  review,
  close,
}: {
  current: Listing;
  next: Listing;
  filled: boolean;
  review: (info: Listing, retain: boolean) => void;
  close: (status: ClosedLink) => void;
}) {
  const same = (page: Listing) => formDetails(current) === formDetails(page);
  const [revisedAgain, reset] = useState(false);
  const keep = !revisedAgain && same(next);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [revisedAgain]);
  const { run, error, pending } = useTask();
  function check(retain: boolean) {
    void run(async () => {
      try {
        const latest = await api<Listing>("i/" + current.id);
        if (
          latest.id !== current.id ||
          !latest.oneOff ||
          latest.privateLinkId ||
          latest.version < next.version
        )
          throw new Error("Check the link again.");
        // While this notice was open the organizer may have changed
        // more than the times. Explain before discarding typed answers.
        if (filled && retain && !same(latest)) {
          reset(true);
          return;
        }
        review(latest, retain && same(latest));
      } catch (error) {
        const status = unavailable(error);
        if (status) {
          close(status);
          return;
        }
        throw error;
      }
    });
  }
  return (
    <main className="av-visitor" {...pageAttributes(current)}>
      <section className="av-surface av-result">
        <span className="av-success">
          <CalendarClock aria-hidden="true" />
        </span>
        <h1 ref={heading} tabIndex={-1}>
          This invitation changed
        </h1>
        <p>Your time is no longer held. You haven’t booked a meeting.</p>
        {filled && (
          <p>
            {keep
              ? "You can keep your answers in this tab and review them before confirming."
              : revisedAgain
                ? "The organizer changed the details again. You’ll start with a new form."
                : "The meeting details changed. You’ll start with a new form."}
          </p>
        )}
        <ErrorLine>{error}</ErrorLine>
        <div className="av-actions">
          <button type="button" className="primary" disabled={pending} onClick={() => check(keep)}>
            {pending ? "Checking…" : "Review times"}
          </button>
          {keep && filled && (
            <button type="button" disabled={pending} onClick={() => check(false)}>
              Clear answers and review
            </button>
          )}
        </div>
      </section>
      <footer>
        <Brand />
      </footer>
    </main>
  );
}
