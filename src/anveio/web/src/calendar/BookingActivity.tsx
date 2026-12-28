import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import type { ActivityItem, ActivityPage } from "./activity";
import { useData, useTask, manage } from "./client";
import { prefix } from "./model";
import { clock, dateIn, dayLabel, rangeLabel } from "./time";
import { ErrorLine, Loading, Modal, Segments } from "./ui";

const messages = {
  accepted: "New booking",
  pending: "Booking requested",
  cancel: "Guest cancelled",
  reschedule: "Guest rescheduled",
  request_withdrawn: "Guest withdrew the request",
  suggested: "Different times suggested",
  proposed: "Times proposed",
  withdrawn: "Proposal withdrawn",
};
function changeLabel(item: ActivityItem) {
  if (item.action === "reschedule" && item.status === "pending") return "New time requested";
  return messages[item.action];
}
function currentStatus(item: ActivityItem) {
  if (item.status === "pending")
    return item.kind === "booking" ? "Awaiting approval" : "Awaiting review";
  if (item.status === "accepted") return "Confirmed";
  if (item.status === "unavailable") return "No open times";
  return item.status.slice(0, 1).toUpperCase() + item.status.slice(1);
}
function clickable(item: ActivityItem) {
  if (item.kind === "alternatives") return prefix + "/edit/" + item.eventTypeId;
  if (item.kind === "booking") return prefix + "/bookings?uid=" + item.id;
  if (item.status === "pending") return prefix + "/bookings?proposal=" + item.id;
  return undefined;
}
export default function BookingActivity({
  zone,
  h24,
  close,
  changed,
}: {
  zone: string;
  h24: boolean;
  close: () => void;
  changed: () => void;
}) {
  const [page, go] = useState(1);
  const [view, show] = useState<"all" | "unread">("all");
  const [note, explain] = useState("");
  const task = useTask();
  const { data, refresh, error } = useData<ActivityPage>(
    "me/activity?view=" + view + "&page=" + page,
    true,
  );
  const visible = data?.items.filter((x) => !x.read) ?? [];
  function stamp(time: string) {
    return dayLabel(dateIn(time, zone), "compact") + " · " + clock(time, zone, h24, true);
  }
  function mark(rows: ActivityItem[]) {
    void task.run(async () => {
      explain("");
      const response = await manage<{ skipped: number }>(
        "me/activity",
        { seen: rows.map(({ id, version }) => ({ id, version })) },
        "PATCH",
      );
      explain(
        response.skipped
          ? "Activity changed. Newer updates are still unread."
          : rows.length === 1
            ? "Marked as read."
            : "Marked these updates as read.",
      );
      refresh();
      changed();
    });
  }
  return (
    <Modal title="Booking activity" close={close}>
      <div className="av-activity av-stack">
        <p>
          Guest suggestions and latest changes to meetings or proposals in the last 30 days. Times
          in {zone.replaceAll("_", " ")}.
        </p>
        <div className="av-row av-wrap">
          <Segments
            label="Show updates"
            value={view}
            values={[
              ["all", "All"],
              ["unread", "Unread"],
            ]}
            choose={(v) => {
              show(v);
              go(1);
              explain("");
            }}
          />
          <div className="av-actions">
            <button
              type="button"
              disabled={!visible.length || task.pending}
              onClick={() => mark(visible)}
            >
              <CheckCheck /> Mark page as read
            </button>
            <button
              className="av-icon"
              type="button"
              disabled={task.pending}
              aria-label="Refresh activity"
              onClick={() => {
                refresh();
                changed();
                explain("");
              }}
            >
              <RefreshCw />
            </button>
          </div>
        </div>
        <ErrorLine>{task.error || error}</ErrorLine>
        {note && <p role="status">{note}</p>}
        {!data && !error && <Loading />}
        {data && (
          <>
            <div className="av-activity-log">
              {!data.items.length ? (
                <p>{view === "unread" ? "No unread updates." : "No recent guest activity."}</p>
              ) : (
                data.items.map((item) => {
                  const href = clickable(item);
                  return (
                    <article key={item.id} data-unread={!item.read}>
                      <div className="av-row av-wrap">
                        <strong>{changeLabel(item)}</strong>
                        <small>
                          <time dateTime={item.at}>{stamp(item.at)}</time>
                        </small>
                      </div>
                      <h3>
                        {item.title} · {item.name}
                      </h3>
                      {item.start && item.end && (
                        <p>{rangeLabel(item.start, item.end, zone, h24, "full")}</p>
                      )}
                      {item.previousStart && <small>Previously {stamp(item.previousStart)}</small>}
                      <div className="av-row av-wrap">
                        <small>{currentStatus(item)}</small>
                        <div className="av-actions">
                          {!item.read ? (
                            <button
                              type="button"
                              className="quiet"
                              disabled={task.pending}
                              aria-label={"Mark read, " + item.title + " · " + item.name}
                              onClick={() => mark([item])}
                            >
                              <Check />
                              Mark read
                            </button>
                          ) : (
                            <small>Read</small>
                          )}
                          {href && (
                            <a className="av-btn" href={href}>
                              {item.kind === "alternatives"
                                ? "Review times"
                                : item.kind === "booking"
                                  ? "View booking"
                                  : "Review proposal"}{" "}
                              <ArrowUpRight />
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
            <div className="av-row av-wrap">
              <small>
                {data.unread} unread{view === "all" ? " · " + data.total + " total" : ""}
              </small>
              {data.pages > 1 && (
                <div className="av-actions">
                  <button
                    className="av-icon"
                    aria-label="Newer activity"
                    type="button"
                    disabled={data.page <= 1 || task.pending}
                    onClick={() => go(data.page - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <small>
                    Page {data.page} of {data.pages}
                  </small>
                  <button
                    className="av-icon"
                    aria-label="Older activity"
                    type="button"
                    disabled={data.page >= data.pages || task.pending}
                    onClick={() => go(data.page + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
