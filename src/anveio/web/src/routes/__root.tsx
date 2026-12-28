import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import "~/styles/app.css";

export const Route = createRootRoute({
  component: RootComponent,
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#ffffff" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/deck/favicon.svg" },
      // The calendar uses Geist without the deck's two display faces.
      ...(matches.some(({ routeId }) => routeId.startsWith("/calendar/"))
        ? ["Geist-Variable"]
        : ["Geist-Variable", "InstrumentSerif-Italic", "NotoSerifDisplay-ExtraCondensedSemiBold"]
      ).map((font) => ({
        rel: "preload",
        href: `/deck/fonts/${font}.woff2`,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous" as const,
      })),
    ],
  }),
});

function RootComponent() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}
