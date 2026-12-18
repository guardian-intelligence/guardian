import { createFileRoute } from "@tanstack/react-router";
import game from "~/breakwater.html?raw";

const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-cache",
  "content-security-policy":
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
  "x-content-type-options": "nosniff",
};

export const Route = createFileRoute("/afterlight-clone-named-by-astra-6-3")({
  server: {
    handlers: {
      GET: () => new Response(game, { headers }),
      HEAD: () => new Response(null, { headers }),
    },
  },
});
