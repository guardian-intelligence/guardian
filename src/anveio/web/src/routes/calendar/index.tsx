import { createFileRoute } from "@tanstack/react-router";
import { prepareCalendar } from "~/calendar/entry";
import { calendarHead } from "~/calendar/calendarHead";
import { CalendarApp, CalendarPending } from "~/calendar/CalendarApp";

export const Route = createFileRoute("/calendar/")({
  component: CalendarApp,
  loader: prepareCalendar,
  pendingComponent: CalendarPending,
  pendingMs: 150,
  pendingMinMs: 0,
  ssr: false,
  head: calendarHead,
});
