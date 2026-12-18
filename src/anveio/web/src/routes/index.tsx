import { createFileRoute } from "@tanstack/react-router";
import profile from "~/profile/profile.html?raw";

const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-cache",
  "content-security-policy":
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
  "x-content-type-options": "nosniff",
};

export const Route = createFileRoute("/")({
  server: {
    handlers: {
      GET: () => new Response(profile, { headers }),
      HEAD: () => new Response(null, { headers }),
    },
  },
});
