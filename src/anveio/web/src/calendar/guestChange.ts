import { api, ambiguousSave, RequestError } from "./client";
import { active, type GuestBooking } from "./model";
type Change =
  | { start: string; reschedulingReason: string; lengthInMinutes: number }
  | { cancellationReason: string; cancelSubsequentBookings: boolean };
type Result = { booking: GuestBooking; outcome: "saved" | "checked" | "changed" };
// Never repeat a cancellation or move on a transport failure. A new
// receipt version tells us what happened, not who made the change.
export async function guestChange(before: GuestBooking, body: Change): Promise<Result> {
  const guest = before.receiptId;
  const move = "start" in body;
  function current(after: GuestBooking | undefined): after is GuestBooking {
    return (
      !!after &&
      after.uid === before.uid &&
      after.receiptId === guest &&
      after.version > before.version
    );
  }
  try {
    const saved = await api<GuestBooking>(move ? "guest/reschedule" : "guest/cancel", {
      guest,
      version: before.version,
      body,
    });
    if (current(saved)) return { booking: saved, outcome: "saved" };
  } catch (error) {
    if (error instanceof RequestError && error.code === "calendar_unavailable") throw error;
    if (!ambiguousSave(error) && !(error instanceof RequestError && error.status === 412))
      throw error;
  }
  const latest = await api<GuestBooking>("guest", { guest }).catch(() => undefined);
  if (!current(latest))
    throw new Error("We couldn’t verify the change. Check your booking before trying again.");
  const matches = move
    ? active(latest) &&
      latest.start === body.start &&
      latest.lengthInMinutes === body.lengthInMinutes
    : latest.status === "cancelled" && !latest.changeRequest;
  return { booking: latest, outcome: matches ? "checked" : "changed" };
}
