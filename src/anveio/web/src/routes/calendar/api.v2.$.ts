import { createFileRoute } from "@tanstack/react-router";
import { handleCalendar } from "~/calendar/api.server";

const run = ({ request }: { request: Request }) => handleCalendar(request);
export const Route = createFileRoute("/calendar/api/v2/$")({
  server: { handlers: { GET: run, POST: run, PUT: run, PATCH: run, DELETE: run } },
});
