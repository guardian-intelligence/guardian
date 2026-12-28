import { clipText } from "./clipText";
import { luminance } from "./appearance";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, Dispatch, SetStateAction } from "react";

const channel = "anveio.calendar/v1";
export function contrast(hex: string) {
  return luminance(hex) > 0.179 ? "#000" : "#fff";
}

function config() {
  const params = new URLSearchParams(location.search);
  const framed = window.parent !== window;
  const embed = framed && params.get("embed") === "1";
  const accent = params.get("accent") ?? "";
  const theme = params.get("theme");
  let parentOrigin = "";
  if (embed) {
    try {
      const origin = new URL(params.get("parentOrigin") ?? "");
      if (
        ["http:", "https:"].includes(origin.protocol) &&
        origin.origin === params.get("parentOrigin")
      )
        parentOrigin = origin.origin;
    } catch {
      /* A standalone iframe has no message receiver. */
    }
  }
  return {
    framed,
    embed,
    parentOrigin,
    theme:
      embed && (theme === "light" || theme === "dark" || theme === "system") ? theme : undefined,
    accent: embed && /^#[a-f0-9]{6}$/i.test(accent) ? accent : "",
  };
}
type Action =
  | "ready"
  | "selected"
  | "confirmed"
  | "requested"
  | "rescheduled"
  | "cancelled"
  | "close";
function emit(event: Action | "resize", height?: number) {
  const { parentOrigin } = config();
  if (parentOrigin)
    window.parent.postMessage({ channel, event, ...(height ? { height } : {}) }, parentOrigin);
}
// The host gets action names only. Receipts, URIs and form values stay in the frame.
export const embedAction = (action: Action) => emit(action);

export function embeddedPath(path: string) {
  const setup = config();
  if (!setup.embed) return path;
  const next = new URL(path, location.origin);
  next.searchParams.set("embed", "1");
  for (const key of ["parentOrigin", "theme", "accent"] as const) {
    const value = setup[key];
    if (value) next.searchParams.set(key, value);
  }
  return next.pathname + next.search + next.hash;
}

type Fields = { name: string; email: string };
let fields: Fields = { name: "", email: "" };
const subscribers = new Set<(details: Fields) => void>();
export function usePrefill(
  setName: Dispatch<SetStateAction<string>>,
  setEmail: Dispatch<SetStateAction<string>>,
  enabled = true,
) {
  useEffect(() => {
    if (!enabled) return;
    function apply(d: Fields) {
      if (d.name) setName((prev) => prev || d.name);
      if (d.email) setEmail((prev) => prev || d.email);
    }
    subscribers.add(apply);
    apply(fields);
    return () => {
      subscribers.delete(apply);
    };
  }, [enabled]);
}

export function useEmbeddedPage() {
  const [setup] = useState(config);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !setup.embed) return;
    let accepted = false;
    const receive = (event: MessageEvent) => {
      if (
        accepted ||
        !setup.parentOrigin ||
        event.origin !== setup.parentOrigin ||
        event.source !== window.parent ||
        event.data?.channel !== channel ||
        event.data.event !== "prefill"
      )
        return;
      const { name, email } = event.data;
      fields = {
        name: typeof name === "string" ? clipText(name.trim(), 120) : "",
        email: typeof email === "string" ? clipText(email.trim(), 254) : "",
      };
      accepted = true;
      for (const fn of subscribers) fn(fields);
    };
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !root.querySelector("dialog[open]"))
        emit("close");
    };
    let prev = 0;
    const update = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height !== prev) {
        prev = height;
        emit("resize", height);
      }
    };
    window.addEventListener("message", receive);
    document.addEventListener("keydown", handle);
    const observer = new ResizeObserver(update);
    observer.observe(root);
    emit("ready");
    return () => {
      window.removeEventListener("message", receive);
      document.removeEventListener("keydown", handle);
      observer.disconnect();
    };
  }, [setup]);
  return {
    framed: setup.framed,
    props: {
      ref,
      className: "av-calendar" + (setup.embed ? " av-embedded" : ""),
      "data-appearance": setup.theme,
      style: (setup.accent
        ? { "--av-button": setup.accent, "--av-button-ink": contrast(setup.accent) }
        : {}) as CSSProperties,
    },
  };
}
