import { TimeGrid, type TimeButton } from "./TimeGrid";
import { useMemo, useState } from "react";
import { wall } from "./time";
import type { Slot } from "./model";
export function DayTimes({
  slots,
  zone,
  h24,
  render,
}: {
  slots: Slot[];
  zone: string;
  h24: boolean;
  render: (slot: Slot) => TimeButton;
}) {
  const [hour, change] = useState("");
  const hours = useMemo(() => {
    const groups = new Map<string, Slot[]>();
    if (slots.length > 32)
      for (const slot of slots) {
        const key = wall(slot.start, zone).time.slice(0, 2);
        const list = groups.get(key);
        if (list) list.push(slot);
        else groups.set(key, [slot]);
      }
    return groups;
  }, [slots, zone]);
  const shown = hours.get(hour) ?? slots;
  return (
    <>
      {hours.size > 1 && (
        <select
          aria-label="Filter by hour"
          value={hours.has(hour) ? hour : ""}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">All hours · {slots.length} times</option>
          {[...hours.keys()].map((h) => (
            <option key={h} value={h}>
              {h24 ? h + ":00" : (+h % 12 || 12) + ":00" + (+h < 12 ? "am" : "pm")}
            </option>
          ))}
        </select>
      )}
      <TimeGrid
        label="Available times"
        dense={!!hours.size}
        key={hour}
        fallback={<p>Choose a different month.</p>}
      >
        {shown.map((slot) => render(slot))}
      </TimeGrid>
    </>
  );
}
