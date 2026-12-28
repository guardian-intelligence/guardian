import { clock, dateIn, dayLabel, wall, instants } from "./time";
import { deadlineLabel } from "./deadline";

export type Suggestions = {
  title: string;
  url: string;
  duration: number;
  zone: string;
  starts: string[];
  h24: boolean;
  limited: boolean;
  cutoff?: string | null | undefined;
};

export function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// The email never contains a receipt, participant details or a reservation.
// Each link performs a fresh check and still requires explicit confirmation.
export function suggestions(input: Suggestions) {
  const { title, url, duration, zone, h24, limited, cutoff } = input;
  const base = new URL(url);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    !/^\/calendar\/(?:p\/[-a-z0-9]+\/[-a-z0-9]+|i\/[-a-f0-9]+)$/.test(base.pathname)
  )
    throw new Error("Choose an Anveio booking link.");
  base.hash = "";
  base.search = "";
  base.searchParams.set("timeZone", zone);
  base.searchParams.set("duration", String(duration));
  const starts = [...new Set(input.starts)].sort();
  const grouped = new Map<string, { label: string; href: string; start: string }[]>();
  const headers = [title, duration + " min · " + zone.replaceAll("_", " ")];
  if (cutoff) headers.push("Accept by " + deadlineLabel(cutoff, zone, h24));
  for (const start of starts) {
    const date = dateIn(start, zone);
    const full = new URL(base);
    full.searchParams.set("date", date);
    full.searchParams.set("month", date.slice(0, 7));
    full.searchParams.set("slot", start);
    // The other occurrence may already have been taken. A single remaining
    // wall time during a fold still needs its offset.
    const repeated = instants(date, wall(start, zone).time, zone).length > 1;
    const item = { start, label: clock(start, zone, h24, repeated), href: full.href };
    const group = grouped.get(date);
    if (!group) grouped.set(date, [item]);
    else group.push(item);
  }
  const days = [...grouped].map(([date, links]) => ({ name: dayLabel(date, "full"), links }));
  const all = limited ? "See all proposed times" : "See all available times";
  const text = [
    ...headers,
    "",
    ...days.flatMap((day) => [day.name, ...day.links.map((l) => l.label + " · " + l.href), ""]),
    all + " · " + base.href,
    "Anveio Calendar",
  ].join("\n");
  const a = (href: string, label: string, style: string) =>
    '<a style="' + style + '" href="' + escapeHtml(href) + '">' + escapeHtml(label) + "</a>";
  const html =
    '<div style="font:14px/1.5 Arial,sans-serif">' +
    headers
      .map((v, i) =>
        i === 0 ? "<strong>" + escapeHtml(v) + "</strong>" : "<div>" + escapeHtml(v) + "</div>",
      )
      .join("") +
    days
      .map(
        (d) =>
          '<p style="margin:16px 0 6px">' +
          escapeHtml(d.name) +
          "</p>" +
          d.links
            .map((l) =>
              a(
                l.href,
                l.label,
                "display:inline-block;border:1px solid #0c604e;border-radius:8px;color:#0c604e;text-decoration:none;padding:7px 14px;margin:0 6px 6px 0",
              ),
            )
            .join(" "),
      )
      .join("") +
    "<p>" +
    a(base.href, all, "color:#0c604e") +
    "</p><small>Anveio Calendar</small></div>";
  return { text, html, headers, days, all, href: base.href };
}
