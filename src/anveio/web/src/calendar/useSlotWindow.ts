import { useCallback, useMemo } from "react";
import { api, useData } from "./client";
import { dateIn, dayAt, monthAt } from "./time";
import type { Slot } from "./model";

type Grouped = Record<string, Slot[]>;
type Props = {
  resource?: string;
  direct?: { options: Slot[]; refresh: () => void } | undefined;
  query: URLSearchParams;
  oneOff: boolean;
  zone: string;
  from: string;
  to: string;
  page: string;
  selected: string;
  span: number;
  guest?: string | undefined;
  routing?: string | undefined;
  omit?: string | undefined;
};

export function useSlotWindow({
  resource = "slots",
  direct,
  query,
  oneOff,
  zone,
  from,
  to,
  page,
  selected,
  span,
  guest,
  routing,
  omit,
}: Props) {
  const datesQuery = new URLSearchParams(query);
  datesQuery.set("format", "days");
  const index = useData<string[]>(oneOff ? "" : resource + "?" + datesQuery, false, guest, routing);
  const dates = index.data ?? [];
  const first = dates[0];
  const last = dates.at(-1);
  const month = page || monthAt(dates.includes(selected) ? selected : (first ?? from));
  const day =
    dates.includes(selected) && monthAt(selected) === month
      ? selected
      : (dates.find((d) => monthAt(d) === month) ?? "");
  const viewStart = day || month;
  const min = first && first < from ? first : from;
  const max = last && last > to ? last : to;
  function path(date: string, number: number) {
    if (oneOff) return resource + "?" + query;
    const params = new URLSearchParams(query);
    params.set("displayFrom", date);
    params.set("displayDays", String(number));
    return resource + "?" + params;
  }
  const window = useData<Grouped>(
    !direct && (oneOff || dates.length) ? path(viewStart, span) : "",
    false,
    guest,
    routing,
  );
  const fetchOptions = direct?.refresh;
  const refresh = useCallback(() => {
    if (fetchOptions) return fetchOptions();
    index.refresh();
    window.refresh();
  }, [index.refresh, window.refresh, fetchOptions]);
  const error = index.error || window.error;
  const ready = !!direct || !!window.data || (!!index.data && !dates.length);
  const times = useMemo(
    () =>
      (direct?.options ?? Object.values(window.data ?? {}).flat())
        .filter((x) => x.start !== omit)
        .sort((a, b) => a.start.localeCompare(b.start)),
    [window.data, omit, direct?.options],
  );
  const days = useMemo(() => {
    const groups = new Map<string, Slot[]>();
    for (const t of times) {
      const d = dateIn(t.start, zone);
      const list = groups.get(d);
      if (list) list.push(t);
      else groups.set(d, [t]);
    }
    return groups;
  }, [times, zone]);
  // Browser tools can read up to seven indexed dates at a time. Combine
  // nearby misses so a week of choices needs just one additional request.
  async function lookup(wanted: string[], signal: AbortSignal) {
    const missing = wanted.filter((d) => !days.has(d) && dates.includes(d));
    const found: Grouped = {};
    while (missing.length) {
      const first = missing.shift()!;
      let count = 1;
      while (missing[0] && missing[0] <= dayAt(first, 6)) {
        const next = missing.shift()!;
        while (dayAt(first, count - 1) < next) count++;
      }
      Object.assign(found, await api<Grouped>(path(first, count), { guest, routing, signal }));
    }
    return wanted.map((d) => days.get(d) ?? found[d] ?? []);
  }
  return {
    data: ready,
    // Keep the dates mounted while the selected day's times load. A
    // newly selected day must remain reachable by keyboard.
    dateIndexReady: ready || (!oneOff && !!index.data),
    dates,
    first,
    last,
    viewStart,
    min,
    max,
    month,
    day,
    days,
    times,
    lookup,
    empty: oneOff ? !times.length : !dates.length,
    refresh,
    error,
  };
}
