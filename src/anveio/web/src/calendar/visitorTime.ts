import { useSyncExternalStore } from "react";
import { validZone } from "./time";

const key = "anveio.calendar.guest.clock";
const locale24 =
  new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === false;
let memory: boolean | undefined;
const listeners = new Set<() => void>();

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

function guestClock() {
  if (memory !== undefined) return memory;
  try {
    const setting = localStorage.getItem(key);
    if (setting === "12" || setting === "24") return setting === "24";
  } catch {
    /* Embedded pages can have storage disabled. */
  }
  return locale24;
}

function chooseClock(h24: boolean) {
  memory = h24;
  try {
    localStorage.setItem(key, h24 ? "24" : "12");
  } catch {
    /* Keep the current page usable without browser storage. */
  }
  listeners.forEach((notify) => notify());
}

// A receipt can open a picker and return to the same mounted component.
// Keep both views on the same clock, without saving any booking fields.
export function useGuestClock() {
  return [useSyncExternalStore(subscribe, guestClock, () => false), chooseClock] as const;
}

// Scope an explicit zone change to this navigation entry. A reload of the
// same invitation keeps the display, a different link starts independently.
export function pageZone(fallback: string) {
  const choice: unknown = history.state?.anveioGuestZone;
  return typeof choice === "string" && validZone(choice) ? choice : fallback;
}
export function rememberPageZone(zone: string) {
  try {
    history.replaceState({ ...history.state, anveioGuestZone: zone }, "");
  } catch {
    /* Continue with in-memory state when history writes are blocked. */
  }
}
