import { createFileRoute } from "@tanstack/react-router";
import { prepareCalendar } from "~/calendar/entry";
import { calendarHead } from "~/calendar/calendarHead";
import { CalendarApp, CalendarPending } from "~/calendar/CalendarApp";

import { createMiddleware } from "@tanstack/react-start";
import { calendarDocument } from "~/calendar/document.server";

const documents = createMiddleware().server(({ request, next }) =>
  calendarDocument(request, async () => (await next()).response),
);

export const Route = createFileRoute("/calendar/$")({
  server: { middleware: [documents] },
  component: CalendarApp,
  loader: prepareCalendar,
  pendingComponent: CalendarPending,
  pendingMs: 150,
  pendingMinMs: 0,
  ssr: false,
  head: calendarHead,
});
