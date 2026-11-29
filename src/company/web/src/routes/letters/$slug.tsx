import { createFileRoute } from "@tanstack/react-router";
import { publishedLetterBySlug } from "~/content/letters.server";
import { letterNotFoundResponse, letterResponse } from "~/features/letters/document.server";

// /letters/$slug — one letter, served as a finished document
// (features/letters/document.server.tsx): title page, text, imprint. The
// head carries the share card, canonical URL, and JSON-LD provenance.
export const Route = createFileRoute("/letters/$slug")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const letter = await publishedLetterBySlug(params.slug);
        return letter ? letterResponse(letter) : letterNotFoundResponse();
      },
    },
  },
});
