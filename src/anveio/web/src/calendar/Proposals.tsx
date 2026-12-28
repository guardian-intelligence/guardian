import { useLocation } from "@tanstack/react-router";
import { useOwner24HourTime } from "./ownerClock";
import { useGuestClock } from "./visitorTime";
import { useEffect, useState } from "react";
import { CalendarCheck, Clock3, RefreshCw } from "lucide-react";
import { absolute, api, manage, useData, useTask } from "./client";
import { embeddedPath } from "./embedding";
import { bookingPath, type Booking } from "./model";
import type { BookingIndex } from "./bookingViews";
import { proposalPath, type ProposalReceipt, type ProposalReview } from "./proposalModel";
import { rangeLabel } from "./time";
import { Brand, CopyButton, ErrorLine, Loading, Modal, PageError } from "./ui";

export function PrivateProposal({ receiptId }: { receiptId: string }) {
  const [h24] = useGuestClock();
  const { data: p, error, refresh } = useData<ProposalReceipt>("proposal", false, receiptId);
  const [withdraw, setWithdraw] = useState(false);
  const action = useTask();
  if (error) return <PageError error={error} reload={refresh} />;
  if (!p) return <Loading />;
  const waiting = p.status === "pending";
  const headings = {
    pending: "Waiting for the organizer",
    confirmed: "Proposal accepted",
    declined: "Proposal declined",
    withdrawn: "Proposal withdrawn",
    expired: "Proposal expired",
  };
  const none = waiting && !p.choices.some((t) => t.available);
  return (
    <main className="av-visitor">
      <div className="av-surface av-result">
        <span className="av-success">
          {p.status === "confirmed" ? <CalendarCheck /> : <Clock3 />}
        </span>
        <h1>{headings[p.status]}</h1>
        <p>
          {p.title} · {p.organizerName}
        </p>
        {p.location && <p>Location · {p.location}</p>}
        {waiting && (
          <p>
            {none
              ? "None of these times is currently available. You can withdraw the proposal and choose other times."
              : "Keep this link to check which time the organizer confirms. These times are not reserved. No email was sent."}
          </p>
        )}
        {p.reason && <p className="av-description">{p.reason}</p>}
        {p.bookingReceiptId ? (
          <a className="av-btn primary" href={embeddedPath(bookingPath(p.bookingReceiptId))}>
            View booking
          </a>
        ) : (
          <div className="av-stack">
            {p.choices.map((t) => (
              <div key={t.start} className="av-line">
                <Clock3 />
                {rangeLabel(t.start, t.end, p.attendee.timeZone, h24)}
                {waiting && !t.available && <span className="av-badge">Unavailable</span>}
              </div>
            ))}
          </div>
        )}
        {waiting && (
          <>
            <div className="av-actions">
              <CopyButton label="Copy private link" text={absolute(proposalPath(p.receiptId))} />
              <button onClick={refresh}>
                <RefreshCw /> Check status
              </button>
            </div>
            {withdraw ? (
              <div className="av-stack">
                <p>The organizer will no longer be able to choose a time.</p>
                <div className="av-actions">
                  <button disabled={action.pending} onClick={() => setWithdraw(false)}>
                    Keep proposal
                  </button>
                  <button
                    className="danger"
                    disabled={action.pending}
                    onClick={() =>
                      void action.run(async () => {
                        await api("proposal/withdraw", {
                          body: {},
                          guest: p.receiptId,
                          version: p.version,
                        });
                        refresh();
                      })
                    }
                  >
                    Confirm withdrawal
                  </button>
                </div>
                <ErrorLine>{action.error}</ErrorLine>
              </div>
            ) : (
              <button className="quiet" onClick={() => setWithdraw(true)}>
                Withdraw proposal
              </button>
            )}
          </>
        )}
      </div>
      <footer>
        <Brand />
      </footer>
    </main>
  );
}

type Props = { data: BookingIndex; refresh: () => void; show: (id: string) => void };
function Review({
  p,
  close,
  data,
  refresh,
  show,
}: Props & { p: ProposalReview; close: () => void }) {
  const h24 = useOwner24HourTime();
  const [reason, setReason] = useState("");
  const [reject, setReject] = useState(false);
  const [pick, select] = useState("");
  const task = useTask();
  const zone = data.profile.timeZone;
  const title = (slug: string) =>
    data.proposals.find((row) => row.id === p.id)?.fields.find((f) => f.slug === slug)?.label ??
    slug;
  const path = "proposals/" + p.id;
  function decide() {
    void task.run(async () => {
      const booking = reject
        ? null
        : await manage<Booking>(path + "/confirm", { start: pick }, "POST", p.version);
      if (reject) await manage(path + "/reject", { reason }, "POST", p.version);
      close();
      refresh();
      if (booking) show(booking.uid);
    });
  }
  return (
    <Modal title={p.title} close={close}>
      <div className="av-stack">
        <strong>{p.attendee.name}</strong>
        <p>
          {[p.attendee.email, p.attendee.phoneNumber, p.attendee.timeZone]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {p.guests.length > 0 && <p>Guests · {p.guests.join(", ")}</p>}
        {p.location && <p>Location · {p.location}</p>}
        {p.topic && <p>Topic · {p.topic}</p>}
        {p.notes && <p className="av-description">{p.notes}</p>}
        {Object.entries(p.answers).map(([slug, value]) => (
          <p key={slug}>
            <strong>{title(slug)}</strong> · {String(value)}
          </p>
        ))}
        {reject ? (
          <label>
            Reason for declining
            <textarea
              value={reason}
              rows={3}
              maxLength={500}
              onChange={(ev) => setReason(ev.target.value)}
            />
          </label>
        ) : (
          <>
            <h3>Choose one time</h3>
            <small>Times in {zone}</small>
            {p.choices.map((t) => (
              <button
                key={t.start}
                className="av-slot"
                disabled={!t.available || task.pending}
                aria-pressed={pick === t.start}
                onClick={() => select(t.start)}
              >
                {rangeLabel(t.start, t.end, zone, h24)}
                {!t.available && " · Unavailable"}
              </button>
            ))}
          </>
        )}
        <p>The guest can see your decision on their private page. No email will be sent.</p>
        <ErrorLine>{task.error}</ErrorLine>
        <div className="av-actions end">
          <button
            disabled={task.pending}
            onClick={() => {
              setReject(!reject);
              task.setError("");
            }}
          >
            {reject ? "Back" : "Decline"}
          </button>
          <button
            className={reject ? "danger" : "primary"}
            disabled={
              task.pending ||
              (!reject && (!pick || !p.choices.some((x) => x.start === pick && x.available)))
            }
            onClick={decide}
          >
            {reject ? "Decline proposal" : "Confirm time"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function Proposals(props: Props) {
  const { proposals } = props.data;
  const search = useLocation({ select: (l) => l.searchStr });
  const proposal = new URLSearchParams(search).get("proposal") ?? "";
  const [id, select] = useState(proposal);
  useEffect(() => select(proposal), [proposal]);
  const current = proposals.find((p) => p.id === id);
  const detail = useData<ProposalReview>(
    current ? "proposals/" + current.id : "",
    true,
    undefined,
    undefined,
    false,
    props.data,
  );
  if (!proposals.length) return null;
  return (
    <section className="av-stack">
      <h2>
        Time proposals <span className="av-count">{proposals.length}</span>
      </h2>
      <div className="av-surface av-rows">
        {proposals.map((p) => (
          <button key={p.id} className="av-item" onClick={() => select(p.id)}>
            <div className="av-item-body">
              <strong>
                {p.title} · {p.name}
              </strong>
              <p>
                {p.available} of {p.total} available
              </p>
            </div>
            <span className="av-badge">Review proposal</span>
          </button>
        ))}
      </div>
      {current &&
        (detail.data && detail.data.status === "pending" ? (
          <Review {...props} key={current.id} p={detail.data} close={() => select("")} />
        ) : (
          <Modal title={current.title} close={() => select("")}>
            {detail.error ? (
              <PageError error={detail.error} reload={detail.refresh} />
            ) : detail.data ? (
              <p>This proposal has closed.</p>
            ) : (
              <Loading />
            )}
          </Modal>
        ))}
    </section>
  );
}
