import { createContext, useContext } from "react";

// The organizer's display preference is private to the workspace. The
// booking page and receipt have an independent visitor clock.
export const OwnerClock = createContext<12 | 24>(12);
export function useOwner24HourTime() {
  return useContext(OwnerClock) === 24;
}
