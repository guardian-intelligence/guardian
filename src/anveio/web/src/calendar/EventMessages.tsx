import { useOwner24HourTime } from "./ownerClock";
import { useState } from "react";
import type { Gathering } from "./eventModel";
import type { MessageCounts, MessageDraft, MessageInput } from "./audienceModel";
import type { ContactTag } from "./contacts";
import { api, manage, useData, useTask } from "./client";
import { CopyButton, ErrorLine, Modal } from "./ui";
import { asInstant, localValue } from "./EventEditor";
import { rangeLabel } from "./time";

const stages = { GOING: "Going", MAYBE: "Maybe", PENDING: "Pending approval" };
const statuses = {
  SCHEDULED_PREVIEW: "Scheduled preview",
  PREVIEW: "Saved preview",
  CANCELLED: "Cancelled",
};
function AudienceCount({ count }: { count: MessageCounts }) {
  return (
    <div>
      <strong>
        {count.recipientCount} {count.recipientCount === 1 ? "recipient" : "recipients"}
      </strong>
      {!!count.skippedPhoneCount && <p>Skipped {count.skippedPhoneCount} with phone only.</p>}
    </div>
  );
}
export function EventMessages({
  event: e,
  history,
  close,
}: {
  event: Gathering;
  history: boolean;
  close: () => void;
}) {
  const h24 = useOwner24HourTime();
  const path = "events/" + e.id + "/messages";
  const [saved, list] = useState(history);
  const drafts = useData<MessageDraft[]>(saved ? path + "?limit=250" : "", true);
  const tags = useData<ContactTag[]>(!saved ? "contacts/tags" : "", true);
  const [subject, title] = useState(""),
    [body, write] = useState("");
  const [segment, group] = useState<MessageInput["segment"]>("GOING");
  const [sessionId, session] = useState(""),
    [locationId, place] = useState(""),
    [checkedIn, attended] = useState(""),
    [contactTagId, tag] = useState("");
  const [scheduledAt, at] = useState("");
  const [preview, show] = useState<MessageCounts>();
  const task = useTask();
  const review = () =>
    task.run(async () => {
      const data: MessageInput = {
        subject,
        body,
        segment,
        ...(locationId ? { locationId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(checkedIn ? { checkedIn: checkedIn === "yes" } : {}),
        ...(contactTagId ? { contactTagId } : {}),
        ...(scheduledAt ? { scheduledAt: asInstant(scheduledAt, e.timeZone) } : {}),
      };
      if (!preview) {
        show(await manage<MessageCounts>(path + "?preview=true", data));
        return;
      }
      await api(path, { body: data, owner: true, recipientCount: preview.recipientCount });
      list(true);
    });
  return (
    <Modal
      title={saved ? "Message history" : preview ? "Review message" : "Message guests"}
      close={close}
    >
      <div className="av-stack">
        <div>
          <strong>{e.title}</strong>
          <p>Local previews only. No email or text will be sent.</p>
        </div>
        {saved ? (
          <>
            {drafts.data?.length === 0 && <p>No saved previews.</p>}
            {drafts.data?.map((row) => (
              <article key={row.id} className="av-subgroup av-stack">
                <div>
                  <strong>{row.subject}</strong>
                  <p>
                    {statuses[row.status]} · {stages[row.segment]}
                  </p>
                  <small>
                    {localValue(row.scheduledAt ?? row.createdAt, e.timeZone).replace("T", " ")} ·{" "}
                    {e.timeZone}
                  </small>
                </div>
                <AudienceCount count={row} />
                <div className="av-preserve">{row.body}</div>
                <div className="av-actions">
                  <CopyButton text={row.subject + "\n\n" + row.body} label="Copy message" />
                  {row.status === "SCHEDULED_PREVIEW" && (
                    <button
                      className="danger"
                      disabled={task.pending}
                      onClick={() =>
                        void task.run(async () => {
                          await manage(path + "/" + row.id + "/cancel");
                          drafts.refresh();
                        })
                      }
                    >
                      Cancel preview
                    </button>
                  )}
                </div>
              </article>
            ))}
            <div className="av-actions end">
              <button onClick={drafts.refresh}>Refresh</button>
              <button onClick={close}>Done</button>
            </div>
          </>
        ) : (
          <form
            className="av-stack"
            onSubmit={(ev) => {
              ev.preventDefault();
              void review();
            }}
          >
            {preview ? (
              <>
                <AudienceCount count={preview} />
                <div className="av-subgroup av-stack">
                  <small>
                    {stages[segment]}
                    {scheduledAt ? " · " + scheduledAt.replace("T", " ") + " " + e.timeZone : ""}
                  </small>
                  <h3>{subject}</h3>
                  <div className="av-preserve">{body}</div>
                </div>
                {scheduledAt && (
                  <p>The preview recounts matching registrations at the selected time.</p>
                )}
                <div className="av-actions end">
                  <button
                    type="button"
                    onClick={() => {
                      show(undefined);
                      task.setError("");
                    }}
                  >
                    Back
                  </button>
                  <button className="primary" disabled={task.pending}>
                    {scheduledAt ? "Schedule preview" : "Save preview"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <label>
                  Guest group
                  <select
                    value={segment}
                    onChange={(ev) => group(ev.target.value as MessageInput["segment"])}
                  >
                    {Object.entries(stages).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {e.kind === "series" && (
                  <label>
                    Sessions
                    <select
                      value={sessionId}
                      onChange={(ev) => {
                        session(ev.target.value);
                        if (!ev.target.value) attended("");
                      }}
                    >
                      <option value="">All upcoming sessions</option>
                      {e.sessions
                        .filter((x) => !x.cancelledAt)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {rangeLabel(x.startTime, x.endTime, e.timeZone, h24)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <details className="av-subgroup">
                  <summary>Filter guests</summary>
                  <div className="av-stack av-audience-list">
                    {!!e.locations.length && (
                      <label>
                        Event location
                        <select value={locationId} onChange={(ev) => place(ev.target.value)}>
                          <option value="">All locations</option>
                          {e.locations.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.label || (x.type === "link" ? "Online" : x.address)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Attendance
                      <select
                        disabled={e.kind === "series" && !sessionId}
                        value={checkedIn}
                        onChange={(ev) => attended(ev.target.value)}
                      >
                        <option value="">Any check-in status</option>
                        <option value="yes">Checked in</option>
                        <option value="no">Not checked in</option>
                      </select>
                    </label>
                    {e.kind === "series" && !sessionId && (
                      <small>Choose one session to filter by attendance.</small>
                    )}
                    {!!tags.data?.length && (
                      <label>
                        Contact tag
                        <select value={contactTagId} onChange={(ev) => tag(ev.target.value)}>
                          <option value="">All guests</option>
                          {tags.data.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </details>
                <label>
                  Subject
                  <input
                    required
                    maxLength={200}
                    value={subject}
                    onChange={(ev) => title(ev.target.value)}
                  />
                </label>
                <label>
                  Message
                  <textarea
                    required
                    maxLength={5000}
                    rows={4}
                    value={body}
                    onChange={(ev) => write(ev.target.value)}
                  />
                </label>
                <label>
                  Preview later · {e.timeZone}
                  <input
                    aria-label="Preview later"
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(ev) => at(ev.target.value)}
                  />
                </label>
                <button className="primary" disabled={task.pending}>
                  Preview message
                </button>
              </>
            )}
          </form>
        )}
        <ErrorLine>{task.error || drafts.error || tags.error}</ErrorLine>
      </div>
    </Modal>
  );
}
