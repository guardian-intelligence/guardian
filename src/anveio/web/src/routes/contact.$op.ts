import { createFileRoute } from "@tanstack/react-router";
import { contact } from "~/profile/contact";

export const Route = createFileRoute("/contact/$op")({
  server: {
    handlers: {
      POST: ({ request, params }) => contact(request, params.op),
    },
  },
});
