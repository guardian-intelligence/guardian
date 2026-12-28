import { createHash, timingSafeEqual } from "node:crypto";
import type { Booking, CalendarState } from "./model";
import type { Call } from "./request";
import { fail } from "./errors";
import { MINUTE } from "./time";

// Recovery is opt-in. Require the already-validated, server-issued hold and a
// random request ID. Neither a public invitation, booking UID, nor one of the
// two headers by itself authorizes seeing a private receipt.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function proof(reference: string, key: string, reservation: string) {
  return createHash("sha256")
    .update(JSON.stringify([reference, key, reservation]))
    .digest();
}
export function saveReceiptProof(s: CalendarState, { headers, body }: Call, bookings: Booking[]) {
  const key = headers.get("idempotency-key"),
    hold = headers.get("x-anveio-reservation");
  if (
    !key ||
    !hold ||
    !uuid.test(key) ||
    !uuid.test(hold) ||
    body.reservationUid !== hold ||
    body.routingFormResponseId ||
    bookings.length !== 1
  )
    return;
  const b = bookings[0]!;
  if (!b.timeOptions && !s.events.some((e) => e.id === b.eventTypeId && e.options)) return;
  const row = s.requests.find((r) => r.key === key);
  if (row && row.uids[0] === b.uid && !row.receiptProof)
    row.receiptProof = proof(b.privateLinkId ?? b.eventTypeId, key, hold).toString("hex");
}
export function lostReceipt(s: CalendarState, { now, headers }: Call, reference: string) {
  const key = headers.get("idempotency-key") ?? "",
    hold = headers.get("x-anveio-reservation") ?? "";
  const row = uuid.test(key) && uuid.test(hold) ? s.requests.find((r) => r.key === key) : undefined;
  const candidate = proof(reference, key, hold);
  const expected = Buffer.from(row?.receiptProof ?? "", "hex");
  if (row && expected.length === candidate.length && timingSafeEqual(expected, candidate)) {
    const b = s.bookings.find((b) => b.uid === row.uids[0]);
    if (
      b &&
      (b.privateLinkId ?? b.eventTypeId) === reference &&
      Date.parse(b.createdAt) + 10 * MINUTE > now
    )
      return { receiptId: b.receiptId, status: b.status };
  }
  fail(404, "not_found", "No recent confirmation was found for this request.");
}
