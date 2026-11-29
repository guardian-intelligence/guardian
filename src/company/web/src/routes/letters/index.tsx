import { createFileRoute } from "@tanstack/react-router";
import { publishedLetters } from "~/content/letters.server";
import { lettersIndexResponse } from "~/features/letters/document.server";

// /letters — the contents page: every published letter, newest first, each
// opening on its own first words. Served as a finished document
// (features/letters/document.server.tsx); there is no client route to
// hydrate.
export const Route = createFileRoute("/letters/")({
  server: {
    handlers: {
      GET: async () => lettersIndexResponse(await publishedLetters()),
    },
  },
});
