import { createFileRoute } from "@tanstack/react-router";
import { blogResponse } from "~/blog/page";
export const Route = createFileRoute("/blog/$slug")({
  server: {
    handlers: {
      GET: ({ request, params }) => blogResponse(request, params.slug),
      HEAD: ({ request, params }) => blogResponse(request, params.slug),
    },
  },
});
