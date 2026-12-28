import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { calendarPageNonce } from "./calendar/pageHeaders.server";
import { routeTree } from "./routeTree.gen";

const requestNonce = createIsomorphicFn().server(() => calendarPageNonce());

export function getRouter() {
  const nonce = requestNonce();
  return createRouter({
    routeTree,
    ...(nonce ? { ssr: { nonce } } : {}),
    defaultPreload: "intent",
    scrollRestoration: true,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
