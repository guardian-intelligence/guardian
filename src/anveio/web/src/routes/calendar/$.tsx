import { createFileRoute } from "@tanstack/react-router";
import { prepareCalendar } from "~/calendar/entry";
import { calendarHead } from "~/calendar/calendarHead";

import { createMiddleware } from "@tanstack/react-start";
import { calendarDocument } from "~/calendar/document.server";

const documents = createMiddleware().server(({ request, next }) =>
  calendarDocument(request, async () => (await next()).response),
);

export const Route = createFileRoute("/calendar/$")({
  server: { middleware: [documents] },
  loader: prepareCalendar,
  ssr: false,
  head: calendarHead,
});
