import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  COMPANY_EXPERIENCE_BOOTSTRAP,
  COMPANY_EXPERIENCE_CRITICAL_CSS,
  prepareCompanyExperience,
} from "~/components/company-home/company-experience";
import { canonicalLink, ogMeta, SITE_URL } from "~/lib/head";

const APEX = new URL(SITE_URL).hostname;
const PROFILE = "https://anveio.com/";

export const Route = createFileRoute("/_workshop/")({
  // TanStack Start also routes HEAD through GET. Keep the landing page on previews.
  server: {
    handlers: {
      GET: ({ request, next }) =>
        new URL(request.url).hostname === APEX ? Response.redirect(PROFILE, 308) : next(),
    },
  },
  beforeLoad: ({ preload }) => {
    // A client-side Home link can reach this route without requesting the document.
    if (!preload && typeof window !== "undefined" && window.location.hostname === APEX) {
      throw redirect({ href: PROFILE, reloadDocument: true });
    }
    prepareCompanyExperience();
  },
  component: LandingPage,
  head: () => ({
    meta: ogMeta({
      slug: "home",
      title: "Guardian Intelligence",
      description:
        "Guardian Intelligence builds reusable software in the open and private systems under enterprise contract.",
      path: "/",
      imageFormat: "png",
    }),
    links: [canonicalLink("/")],
    styles: [{ children: COMPANY_EXPERIENCE_CRITICAL_CSS }],
    scripts: [{ children: COMPANY_EXPERIENCE_BOOTSTRAP }],
  }),
});

function LandingPage() {
  return null;
}
