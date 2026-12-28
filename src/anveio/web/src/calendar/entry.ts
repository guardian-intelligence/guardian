import { lazyRouteComponent } from "@tanstack/react-router";

export const PublicLink = lazyRouteComponent(() => import("./Booker"), "PublicLink");
export const Workspace = lazyRouteComponent(() => import("./Workspace"), "Workspace");
export const OneOff = lazyRouteComponent(() => import("./OneOff"), "OneOff");

// Load code alongside the route. The mounted screen still owns every
// read, including recovery of an existing receipt before fetching an offer.
export async function prepareCalendar({ location }: { location: { pathname: string } }) {
  const path = location.pathname;
  if (/^\/calendar\/(?:i\/[\w-]+|p\/[\w-]+\/[\w-]+)\/?$/.test(path)) {
    await PublicLink.preload?.();
  } else if (/^\/calendar(?:\/new)?\/?$/.test(path)) {
    await Promise.all([Workspace.preload?.(), OneOff.preload?.()]);
  }
}
