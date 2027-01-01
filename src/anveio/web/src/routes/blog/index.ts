import { createFileRoute } from "@tanstack/react-router";
import { blogResponse } from "~/blog/page";
export const Route = createFileRoute("/blog/")({
  server: {
    handlers: {
      GET: ({ request }) => blogResponse(request),
      HEAD: ({ request }) => blogResponse(request),
    },
  },
});
