import { useState } from "react";
import { api, RequestError, useTask } from "./client";
import { embedAction, embeddedPath } from "./embedding";
import { bookingPath, type Status } from "./model";
import { Brand, ErrorLine } from "./ui";

export type Claim = { reference: string; key: string; reservation: string };
const item = (id: string) => "anveio.calendar.claim." + id;
export const holdKey = (id: string) => "anveio.calendar.hold." + id;
export function rememberClaim({ reference, key, reservation }: Claim) {
  try {
    // Keep only opaque references in this tab. Never save attendee data.
    sessionStorage.setItem(item(reference), JSON.stringify({ key, reservation, at: Date.now() }));
  } catch {
    /* Recovery in memory still works. */
  }
}
export function clearClaim({ reference }: Claim, success = false) {
  try {
    sessionStorage.removeItem(item(reference));
    if (success) sessionStorage.removeItem(holdKey(reference));
  } catch {
    /* Storage may be disabled in an embed. */
  }
}
export function lostClaim(path: string): Claim | undefined {
  const reference = /^i\/([a-f0-9-]{36})$/.exec(path)?.[1];
  if (!reference) return;
  try {
    const raw = sessionStorage.getItem(item(reference));
    if (!raw) return;
    const { key, reservation, at } = JSON.parse(raw);
    if (
      /^[0-9a-f-]{36}$/.test(key) &&
      /^[0-9a-f-]{36}$/.test(reservation) &&
      Number.isFinite(at) &&
      Date.now() - at < 600000
    )
      return { reference, key, reservation };
    sessionStorage.removeItem(item(reference));
  } catch {
    /* Never require web storage for a booking. */
  }
  return;
}
export function RecoverReceipt({
  claim,
  dismiss,
  standalone = false,
}: {
  claim: Claim;
  dismiss: () => void;
  standalone?: boolean;
}) {
  const Heading = standalone ? "h1" : "h2";
  const task = useTask();
  const [miss, notFound] = useState(false);
  const check = () =>
    task.run(async () => {
      notFound(false);
      try {
        const { receiptId, status } = await api<{ receiptId: string; status: Status }>(
          "i/" + claim.reference + "/receipt",
          { key: claim.key, reservation: claim.reservation },
        );
        clearClaim(claim, true);
        if (status === "pending" || status === "accepted")
          embedAction(status === "pending" ? "requested" : "confirmed");
        location.replace(embeddedPath(bookingPath(receiptId)));
      } catch (error) {
        if (error instanceof RequestError && error.status === 404) {
          notFound(true);
          throw new Error(
            "No recent confirmation found. If you just submitted, check once more. You can also return to the invitation.",
          );
        }
        throw new Error("We couldn’t connect. Check your connection and try again.");
      }
    });
  return (
    <section className="av-result av-surface">
      <Brand />
      <Heading>Check your booking</Heading>
      <p>
        Confirmation was interrupted. You can look for a saved receipt in this tab for 10 minutes
        without making another booking.
      </p>
      <ErrorLine>{task.error}</ErrorLine>
      <div className="av-actions">
        {miss && (
          <button
            type="button"
            disabled={task.pending}
            onClick={() => {
              clearClaim(claim);
              dismiss();
            }}
          >
            Back to invitation
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={task.pending}
          onClick={() => void check()}
        >
          {task.pending ? "Checking…" : "Find my booking"}
        </button>
      </div>
    </section>
  );
}
