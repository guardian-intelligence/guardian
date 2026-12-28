import { randomBytes } from "node:crypto";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";

// One router per request. Start uses this same nonce on its hydration scripts.
// Leave the site's other pages, static assets and the API's sandbox alone.
export function calendarPageNonce() {
  if (import.meta.env.DEV) return;
  const { pathname } = new URL(getRequest().url);
  if (
    !/^\/calendar(?:\/|$)/.test(pathname) ||
    pathname.startsWith("/calendar/api/") ||
    /^\/calendar\/(?:p|i)\/.*(?:\.md|\/llms\.txt)\/?$/.test(pathname)
  )
    return;

  const nonce = randomBytes(24).toString("base64");
  const guestFrame =
    /^\/calendar\/(?:i\/[\w-]+|p\/[\w-]+\/[\w-]+|booking|proposal|sequence)\/?$/.test(pathname);
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
    "connect-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "worker-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "'",
    "script-src-attr 'none'",
    ...(guestFrame ? [] : ["frame-ancestors 'none'"]),
  ];
  setResponseHeader("Content-Security-Policy", policy.join("; "));
  return nonce;
}
