import { closedLink, useGuestClosure, type ClosedLink } from "./GuestClosure";
import { proposalPath, type ProposalReceipt } from "./proposalModel";
import { embedAction, embeddedPath } from "./embedding";
import { type useGuestFields, GuestFields } from "./GuestFields";
import { useRef, useState } from "react";
import { useRemaining, rememberHold } from "./useReservation";
import { Check } from "lucide-react";
import { ambiguousSave, RequestError, saveOnce, useTask } from "./client";
import { RecoverReceipt, clearClaim, rememberClaim, type Claim } from "./RecoverReceipt";
import { bookingPath, type GuestBooking, type Listing, type PublicHold, type Slot } from "./model";
import { ErrorLine } from "./ui";

import { GuestNotice } from "./BookingCard";
import type { Handoff } from "./routingModel";
export type MovingBooking = GuestBooking & {
  move: (start: string, reason: string, lengthInMinutes: number) => Promise<void>;
};
type Props = {
  handoff: Handoff | undefined;
  info: Listing;
  duration: number;
  slot: Slot;
  proposals: Slot[];
  hold: PublicHold | undefined;
  existing: MovingBooking | undefined;
  form: ReturnType<typeof useGuestFields>;
  closeLink: (status: ClosedLink) => void;
  updated: (latest: Listing) => void;
  renew: () => Promise<void>;
  back: () => Promise<void>;
};
export function BookForm({
  info,
  form,
  duration,
  slot,
  proposals,
  hold,
  existing,
  handoff,
  closeLink,
  updated,
  back,
  renew,
}: Props) {
  const [requested, setCount] = useState(info.recurrence?.occurrences ?? 1);
  const dates = hold?.series?.meetings;
  const count = dates?.length ?? requested;
  const { remaining, expired } = useRemaining(hold);
  const { run, pending, error } = useTask();
  const retry = useRef({ body: "", key: "" });
  const [interrupted, recover] = useState<Claim>();
  const stopCheck = useGuestClosure(
    info,
    info.oneOff && hold && !handoff && !existing && !info.privateLinkId && !pending && !interrupted
      ? hold.uid
      : undefined,
    closeLink,
    updated,
    remaining === 0 || !!error,
  );
  function submit() {
    if (remaining === 0 || pending) return;
    stopCheck();
    void run(async () => {
      if (existing) {
        await existing.move(slot.start, form.payload.notes, duration);
        return;
      }
      const body = {
        ...(info.privateLinkId ? { privateLinkId: info.privateLinkId } : { eventTypeId: info.id }),
        discovery: info.discovery
          ? { listingId: info.discovery.listingId, version: info.discovery.version }
          : undefined,
        ...form.payload,
        ...(proposals.length
          ? { starts: proposals.map((t) => t.start) }
          : {
              start: slot.start,
              recurrenceCount: count,
              reservationUid: hold?.uid,
              ...(dates ? { recurrenceStarts: dates.map((d) => d.start) } : {}),
            }),
        lengthInMinutes: duration,

        routingFormResponseId: handoff?.id,
      };
      const serialized = JSON.stringify(body);
      if (serialized !== retry.current.body)
        retry.current = { body: serialized, key: crypto.randomUUID() };
      if (proposals.length) {
        const result = await saveOnce<ProposalReceipt>("proposals", {
          body,
          version: info.version,
          key: retry.current.key,
        });
        embedAction("requested");
        location.replace(embeddedPath(proposalPath(result.receiptId)));
        return;
      }
      const claim =
        info.oneOff && hold && !handoff
          ? { reference: info.id, key: retry.current.key, reservation: hold.uid }
          : undefined;
      if (claim) rememberClaim(claim);
      let result: GuestBooking | GuestBooking[];
      try {
        result = await saveOnce<GuestBooking | GuestBooking[]>("bookings", {
          body,
          key: retry.current.key,
          reservation: claim?.reservation,
        });
      } catch (error) {
        const closed = closedLink(error);
        if (closed) {
          if (claim) clearClaim(claim);
          rememberHold(handoff?.id ?? info.id);
          closeLink(closed);
          return;
        }
        if (error instanceof RequestError && error.code === "reservation_expired") {
          if (claim) clearClaim(claim);
          expired();
          return;
        }
        if (claim) {
          if (
            ambiguousSave(error) &&
            !(error instanceof RequestError && error.code === "calendar_unavailable")
          ) {
            recover(claim);
            return;
          }
          clearClaim(claim);
        }
        throw error;
      }
      if (claim) clearClaim(claim, true);
      else rememberHold(handoff?.id ?? info.id);
      const bookings = Array.isArray(result) ? result : [result];
      embedAction(bookings.some((b) => b.status === "pending") ? "requested" : "confirmed");
      location.replace(embeddedPath(bookingPath(bookings.map((b) => b.receiptId).join(","))));
    });
  }
  if (interrupted) return <RecoverReceipt claim={interrupted} dismiss={() => recover(undefined)} />;
  return (
    <form
      className="av-fields av-guest-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {existing && (
        <>
          <h2>Reschedule meeting</h2>
          {existing.lengthInMinutes !== duration && (
            <p>
              Duration will change from {existing.lengthInMinutes} to {duration} minutes.
            </p>
          )}
          <p>
            {existing.changeRequest
              ? "Choose a new time to restore your booking."
              : "Your original time stays booked until you confirm this change."}
          </p>
        </>
      )}
      {dates && (
        <div className="av-row">
          <strong>
            {count} {count === 1 ? "meeting" : "meetings"}
          </strong>
          <button
            className="quiet"
            type="button"
            disabled={pending}
            onClick={() => {
              stopCheck();
              void run(back);
            }}
          >
            Review dates
          </button>
        </div>
      )}
      <GuestFields form={form}>
        {info.recurrence && !existing && !dates && (
          <label>
            Number of meetings
            <select value={count} onChange={(e) => setCount(+e.target.value)}>
              {Array.from({ length: info.recurrence.occurrences }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
        )}
      </GuestFields>
      {info.seated && (
        <small>
          One seat per person.{" "}
          {info.shareSeatNames
            ? "Other confirmed guests will see your name. Your email address stays private."
            : "Other guests won’t see your name or email."}
        </small>
      )}
      <GuestNotice proposing={!!proposals.length} />
      {remaining !== undefined && (
        <small role={remaining ? "timer" : "status"}>
          {remaining
            ? "Held for " +
              Math.floor(remaining / 60) +
              ":" +
              String(remaining % 60).padStart(2, "0")
            : "The hold expired. Check this time again or choose another."}
        </small>
      )}
      {remaining === 0 && (
        <button
          disabled={pending}
          type="button"
          onClick={() => {
            stopCheck();
            void run(renew);
          }}
        >
          Check time again
        </button>
      )}
      <ErrorLine>{error}</ErrorLine>
      {error && form.recovery}
      <div className="av-actions end">
        <button
          type="button"
          className="quiet"
          disabled={pending}
          onClick={() => {
            stopCheck();
            void run(back);
          }}
        >
          Back
        </button>
        <button className="primary" type="submit" disabled={pending || remaining === 0}>
          <Check />
          {pending
            ? "Saving…"
            : existing
              ? "Confirm change"
              : proposals.length
                ? "Submit proposal"
                : info.confirmationPolicy
                  ? "Request booking"
                  : "Confirm"}
        </button>
      </div>
    </form>
  );
}
