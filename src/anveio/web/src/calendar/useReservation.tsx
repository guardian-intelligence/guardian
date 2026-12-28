import { useEffect, useEffectEvent, useState } from "react";
import { ambiguousSave, api, RequestError, saveOnce, useLiveChecks } from "./client";
import type { PublicHold } from "./model";
import { holdKey } from "./RecoverReceipt";
import { ErrorLine, Loading } from "./ui";
import { endOf, rangeLabel } from "./time";

// One tab can remember an opaque hold ID or the private attempt key if no
// reply arrived. The latter supports a read-only lookup, never a new POST.
const path = "slots/reservations";
const attempt = "attempt:";
function saved(id: string) {
  try {
    const value = sessionStorage.getItem(holdKey(id)) ?? "";
    return /^(?:attempt:)?[0-9a-f-]{36}$/.test(value) ? value : "";
  } catch {
    return "";
  }
}
export function rememberHold(id: string, value = "") {
  try {
    if (value) sessionStorage.setItem(holdKey(id), value);
    else sessionStorage.removeItem(holdKey(id));
  } catch {
    /* A third-party embed may not have storage. */
  }
}
async function lookup(ticket: string, reference: string, signal?: AbortSignal) {
  const pending = ticket.startsWith(attempt);
  return api<PublicHold>(
    pending ? path + "?reference=" + encodeURIComponent(reference) : path + "/" + ticket,
    {
      ...(pending ? { key: ticket.slice(attempt.length) } : {}),
      ...(signal ? { signal } : {}),
    },
  );
}
type Props = {
  id: string;
  reference: string;
  resume: boolean;
  restore: (hold: PublicHold) => boolean;
  missing: () => void;
};
export function useReservation({ id, reference, resume, restore, missing }: Props) {
  const [hold, setHold] = useState<PublicHold>();
  const [ticket, check] = useState(() => (resume ? saved(id) : ""));
  const [offline, setOffline] = useState(false);
  function keep(active?: PublicHold) {
    setHold(active);
    rememberHold(id, active?.uid);
  }
  function dismiss() {
    keep();
    check("");
    setOffline(false);
    missing();
  }
  const finish = useEffectEvent((result?: PublicHold) => {
    if (result && result.reference === reference && restore(result)) {
      keep(result);
      check("");
    } else dismiss();
  });
  useEffect(() => {
    if (!ticket || offline) return;
    const controller = new AbortController();
    lookup(ticket, reference, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) finish(result);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof RequestError && err.status === 404) finish();
        else setOffline(true);
      });
    return () => controller.abort();
  }, [ticket, offline, reference]);
  useLiveChecks(!!ticket && offline, () => setOffline(false), 0);

  async function place(body: unknown, version: number) {
    if (hold) {
      // A suspended tab or clock adjustment may make the timer run out
      // early. Check the old hold first and never extend a valid one.
      try {
        const active = await lookup(hold.uid, reference);
        if (
          active.reference === reference &&
          active.start === hold.start &&
          active.end === hold.end
        ) {
          keep(active);
          return true;
        }
        throw new RequestError(
          412,
          "Your held time changed. Reload to see the current time.",
          "hold_changed",
        );
      } catch (error) {
        if (!(error instanceof RequestError && error.status === 404)) throw error;
      }
    }
    const key = crypto.randomUUID();
    const pending = attempt + key;
    rememberHold(id, pending);
    try {
      keep(await saveOnce<PublicHold>(path, { key, body, version }));
      return true;
    } catch (error) {
      if (
        ambiguousSave(error) &&
        !(error instanceof RequestError && error.code === "calendar_unavailable")
      ) {
        check(pending);
        return false;
      }
      rememberHold(id);
      throw error;
    }
  }
  function recheck() {
    if (hold) check(hold.uid);
  }
  async function change(body: unknown, version?: number) {
    if (!hold) return;
    try {
      const moved = await api<PublicHold>(
        path + "/" + hold.uid + (version === undefined ? "/series" : ""),
        {
          method: "PATCH",
          holdVersion: hold.holdVersion,
          version,
          body,
        },
      );
      keep(moved);
      return moved;
    } catch (error) {
      // The update might have committed. Only read the same UID. Replaying
      // the switch could extend its timer or replace a later selection.
      if (
        ambiguousSave(error) ||
        (error instanceof RequestError && (error.status === 404 || error.code === "hold_changed"))
      ) {
        recheck();
        return;
      }
      throw error;
    }
  }
  async function release() {
    if (!hold) return;
    try {
      await api(path + "/" + hold.uid, { method: "DELETE", holdVersion: hold.holdVersion });
    } catch (error) {
      if (error instanceof RequestError && error.code === "hold_changed") throw error;
      // If the reply was lost, a second Back can safely finish on a 404.
      if (!(error instanceof RequestError && error.status === 404))
        throw new Error("We couldn’t release this time. Check your connection and try Back again.");
    }
    keep();
  }
  const checking = ticket ? (
    offline ? (
      <section className="av-stack av-pad">
        <h2>Check your time</h2>
        <p role="alert">
          We couldn’t check your hold. Reconnect to check again or return to see other times.
        </p>
        <button className="primary" type="button" onClick={() => setOffline(false)}>
          Check hold
        </button>
        <button className="quiet" type="button" onClick={dismiss}>
          Return to times
        </button>
      </section>
    ) : (
      <Loading />
    )
  ) : null;
  return {
    hold,
    place,
    recheck,
    change: (body: unknown, version: number) => change(body, version),
    adjust: (body: unknown) => change(body),
    release,
    forget: () => keep(),
    checking,
  };
}

// Absolute device time can be hours ahead of the server. Start with the
// server's own interval and count elapsed time, including time asleep.
export function useRemaining(hold?: PublicHold) {
  const [seconds, set] = useState<number>();
  const [invalid, expire] = useState<PublicHold>();
  useEffect(() => {
    if (!hold) return;
    const span = Date.parse(hold.expiresAt) - Date.parse(hold.serverTime);
    const initial = Date.now(),
      start = performance.now();
    function tick() {
      const elapsed = Math.max(0, performance.now() - start, Date.now() - initial);
      set(Math.max(0, Math.ceil((span - elapsed) / 1000)));
    }
    tick();
    const interval = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [hold]);
  return { remaining: hold && invalid === hold ? 0 : seconds, expired: () => expire(hold) };
}

export function HeldChoice({
  hold,
  requested,
  duration,
  zone,
  h24,
  pending,
  error,
  resume,
  change,
  back,
}: {
  hold: PublicHold;
  requested: string;
  duration: number;
  zone: string;
  h24: boolean;
  pending: boolean;
  error: string;
  resume: () => void;
  change: () => void;
  back: () => void;
}) {
  const { remaining } = useRemaining(hold);
  return (
    <section className="av-pad av-stack av-switch-time">
      <div>
        <h2>Which time would you like?</h2>
        <p>Both times are in {zone}.</p>
      </div>
      <div className="av-stack av-subgroup">
        <div>
          <strong>Your held time</strong>
          <p>{rangeLabel(hold.start, hold.end, zone, h24)}</p>
        </div>
        {remaining !== undefined && (
          <small role="timer">
            {remaining > 0
              ? Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0") + " left"
              : "The hold may have expired."}
          </small>
        )}
        <button type="button" disabled={pending} onClick={resume}>
          {remaining === 0 ? "Check hold" : "Keep held time"}
        </button>
      </div>
      <div className="av-stack av-subgroup">
        <div>
          <strong>Time from this link</strong>
          <p>{rangeLabel(requested, endOf(requested, duration), zone, h24)}</p>
        </div>
        <small>
          If this time is unavailable, your current hold stays in place until it expires.
        </small>
        <button
          type="button"
          disabled={pending || remaining === 0}
          className="primary"
          onClick={change}
        >
          Switch time
        </button>
      </div>
      <ErrorLine>{error}</ErrorLine>
      <button type="button" disabled={pending} className="quiet" onClick={back}>
        Release and see times
      </button>
    </section>
  );
}
