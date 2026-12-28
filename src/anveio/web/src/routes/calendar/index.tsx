import { createFileRoute } from "@tanstack/react-router";
import { prepareCalendar } from "~/calendar/entry";
import { calendarHead } from "~/calendar/calendarHead";

export const Route = createFileRoute("/calendar/")({
  loader: prepareCalendar,
  ssr: false,
  head: calendarHead,
});
