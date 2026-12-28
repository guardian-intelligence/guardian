import { useEffect, useState, type ReactNode } from "react";
import { LogOut, LockKeyhole } from "lucide-react";
import { api, local, useData, useTask } from "./client";
import { Brand, ErrorLine, Loading, PageError } from "./ui";

type Session =
  | { authenticated: false; googleSignIn?: boolean }
  | { authenticated: true; expiresAt: string; idleUntil: string };
const changed = "anveio.calendar.session";
function announce() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(changed);
  channel.postMessage("refresh");
  channel.close();
}
function OwnerLogin({ complete, google = false }: { complete: () => void; google?: boolean }) {
  const task = useTask();
  return (
    <main className="av-center">
      <section className="av-surface av-owner-login">
        <Brand />
        <div>
          <h1>Sign in to Calendar</h1>
          <p>Open your Anveio scheduling workspace.</p>
        </div>
        {google && (
          <>
            {location.search.includes("signin=failed") && (
              <p role="alert">
                Google sign-in failed. Choose the organizer’s account and try again.
              </p>
            )}
            <a href="/calendar/api/v2/google/start" className="av-btn primary large">
              Sign in with Google
            </a>
          </>
        )}
        <details open={!google}>
          {google && <summary>Use an organizer token</summary>}
          <form
            className="av-stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const input = form.elements.namedItem("access") as HTMLInputElement;
              const access = input.value.trim();
              form.reset();
              void task.run(async () => {
                if (!/^[\w.~-]{32,512}$/.test(access))
                  throw new Error("Check the organizer access token.");
                await api("session", { owner: true, method: "POST", access });
                complete();
                announce();
              });
            }}
          >
            <label>
              Organizer access token
              <input type="password" name="access" autoComplete="off" maxLength={512} required />
            </label>
            <ErrorLine>{task.error}</ErrorLine>
            <button className="primary large" disabled={task.pending}>
              <LockKeyhole />
              {task.pending ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </details>
        <a href="/calendar/privacy">Calendar privacy</a>
        <small>Meeting guests can open their invitation link directly.</small>
      </section>
    </main>
  );
}

export function OwnerSignOut() {
  const task = useTask();
  return (
    <>
      <button
        type="button"
        disabled={task.pending}
        onClick={() =>
          void task.run(async () => {
            await api("session", { owner: true, method: "DELETE" });
            announce();
            window.dispatchEvent(new Event(changed));
          })
        }
      >
        <LogOut />
        Sign out
      </button>
      <ErrorLine>{task.error}</ErrorLine>
    </>
  );
}

function SharedSession({ children }: { children: ReactNode }) {
  const [generation, recheck] = useState(0);
  const { data, error, refresh } = useData<Session>("session?view=" + generation, true);
  useEffect(() => {
    // A sign-out in any tab immediately hides the previous private snapshot.
    const lock = () => recheck((n) => n + 1);
    const tab = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(changed) : undefined;
    tab?.addEventListener("message", lock);
    window.addEventListener(changed, lock);
    const onRestore = (e: PageTransitionEvent) => {
      if (e.persisted) lock();
    };
    window.addEventListener("pageshow", onRestore);
    return () => {
      window.removeEventListener(changed, lock);
      window.removeEventListener("pageshow", onRestore);
      tab?.close();
    };
  }, []);
  useEffect(() => {
    if (!data?.authenticated) return;
    const remaining = Math.min(Date.parse(data.expiresAt), Date.parse(data.idleUntil)) - Date.now();
    const deadline = setTimeout(() => recheck((n) => n + 1), Math.max(1000, remaining + 200));
    // Extend the idle deadline only on interaction, never from background polls.
    const started = Date.now();
    let pending = false;
    function activity() {
      if (pending || document.visibilityState !== "visible" || Date.now() - started < 120000)
        return;
      pending = true;
      void api("session", { method: "PUT", owner: true }).then(refresh, () =>
        recheck((n) => n + 1),
      );
    }
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    return () => {
      clearTimeout(deadline);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
    };
  }, [data, refresh]);
  if (error) return <PageError error={error} reload={refresh} />;
  if (!data) return <Loading />;
  if (!data.authenticated) return <OwnerLogin complete={refresh} google={!!data.googleSignIn} />;
  return children;
}

export function OwnerGate({ children }: { children: ReactNode }) {
  if (local()) return children;
  if (location.protocol !== "https:") return <PageError error="Open Anveio Calendar over HTTPS." />;
  return <SharedSession>{children}</SharedSession>;
}
