import { ChevronDown, Moon, RotateCw } from "lucide-react";
import { useData, useLiveChecks } from "./client";
import { restrictionLabels, type InviteCheck } from "./restrictions";
import { clock, iso } from "./time";
import { prefix, type EventType } from "./model";

export type Spacing = Pick<
  EventType,
  "minimumBookingNotice" | "beforeEventBuffer" | "afterEventBuffer"
>;
const fields = [
  ["minimumBookingNotice", "Minimum notice", 525600],
  ["beforeEventBuffer", "Before meeting", 1440],
  ["afterEventBuffer", "After meeting", 1440],
] as const;
export const validSpacing = (value: Spacing) =>
  fields.every(
    ([key, , max]) => Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= max,
  );

export function MeetingSpacing({
  value,
  change,
}: {
  value: Spacing;
  change: (next: Spacing) => void;
}) {
  return (
    <>
      {fields.map(([key, label, max]) => (
        <label key={key}>
          {label} in minutes
          <input
            type="number"
            min="0"
            max={max}
            value={value[key] || ""}
            placeholder="0"
            onChange={(ev) => change({ ...value, [key]: Number(ev.target.value) })}
          />
        </label>
      ))}
    </>
  );
}

export function draftParams(
  duration: number,
  zone: string,
  spacing: Spacing,
  existing?: EventType,
) {
  const q = new URLSearchParams({ lengthInMinutes: String(duration), timeZone: zone });
  for (const [key] of fields) q.set(key, String(spacing[key]));
  if (existing) q.set("eventTypeId", existing.id);
  return q;
}

export function useInvitePreview({
  enabled,
  duration,
  zone,
  grid,
  chosen,
  extra,
  existing,
  bookingUid,
  spacing,
}: {
  enabled: boolean;
  duration: number;
  zone: string;
  grid: number[];
  chosen: string[];
  extra: number[];
  existing?: EventType | undefined;
  bookingUid?: string | undefined;
  spacing: Spacing;
}) {
  const times = [...new Set([...grid.map(iso), ...chosen, ...extra.map(iso)])].sort();
  const q = draftParams(duration, zone, spacing, existing);
  if (bookingUid) q.set("bookingUid", bookingUid);
  for (const t of times) q.append("start", t);
  const path = enabled && times.length ? "invites/availability?" + q.toString() : "";
  const { data, refresh, error } = useData<InviteCheck[]>(path, true);
  useLiveChecks(!!path, refresh);
  const index = new Map(data?.map((o) => [o.start, o]));
  return { index, refresh, error, checking: !!path && !data && !error };
}

export function explanation(check?: InviteCheck) {
  if (!check) return "";
  if (!check.available) return check.restrictions.map((key) => restrictionLabels[key]).join(". ");
  if (!check.withinHours) return "Outside your usual hours";
  return "";
}
export function InviteConflicts({
  index,
  grid,
  h24,
  zone,
  refresh,
  checking,
  error,
}: {
  index: Map<string, InviteCheck>;
  grid: number[];
  h24: boolean;
  zone: string;
  refresh: () => void;
  checking: boolean;
  error?: string | undefined;
}) {
  const checked = grid.map((t) => index.get(iso(t))).filter((c): c is InviteCheck => !!c);
  const blocked = checked.filter((o) => !o.available);
  const incomplete = [...index.values()].some((o) => o.restrictions.includes("COVERAGE"));
  const outside = checked.some((o) => o.available && !o.withinHours);
  const grouped = new Map<string, string[]>();
  for (const check of blocked) {
    const reason = explanation(check);
    grouped.set(reason, [...(grouped.get(reason) ?? []), clock(check.start, zone, h24)]);
  }
  return (
    <div className="av-invite-check">
      {checking ? (
        <small role="status">Checking availability…</small>
      ) : error ? (
        <small role="alert">{error}</small>
      ) : incomplete ? (
        <div>
          <small role="status">The calendar file doesn’t cover every time.</small>
          <a className="av-under" href={prefix + "/apps"} target="_blank" rel="noopener noreferrer">
            Refresh calendars
          </a>
        </div>
      ) : blocked.length ? (
        <details>
          <summary>
            {blocked.length} unavailable <ChevronDown />
          </summary>
          {[...grouped].map(([reason, starts]) => (
            <p key={reason}>
              <strong>{reason}</strong>
              <br />
              {starts.join(", ")}
            </p>
          ))}
        </details>
      ) : outside ? (
        <small>
          <Moon /> Outside usual hours
        </small>
      ) : (
        <small>{checked.length ? "No conflicts" : "No suggested times"}</small>
      )}
      <button
        type="button"
        className="av-icon quiet"
        aria-label="Check availability again"
        title="Check availability again"
        onClick={refresh}
        disabled={checking}
      >
        <RotateCw />
      </button>
    </div>
  );
}
