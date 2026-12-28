import { createFileRoute } from "@tanstack/react-router";
import { CalendarApp, CalendarPending } from "~/calendar/CalendarApp";

// The composer index and nested screens share a document and organizer session.
export const Route = createFileRoute("/calendar")({
  component: CalendarApp,
  pendingComponent: CalendarPending,
  ssr: false,
});
