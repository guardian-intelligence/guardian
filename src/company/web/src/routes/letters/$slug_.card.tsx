import { createFileRoute } from "@tanstack/react-router";
import { publishedLetterBySlug } from "~/content/letters.server";
import { letterCardResponse, letterNotFoundResponse } from "~/features/letters/document.server";

// /letters/$slug/card — the letter's share card as a 1200×630 page, the
// source scripts/render-letter-og.mjs photographs into public/og-png.
export const Route = createFileRoute("/letters/$slug_/card")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const letter = await publishedLetterBySlug(params.slug);
        return letter ? letterCardResponse(letter) : letterNotFoundResponse();
      },
    },
  },
});
