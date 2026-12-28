import { cityLabel, searchZones } from "./zoneNames";
import { single, countQuery } from "./request";
import { invalid } from "./errors";

// A local IANA catalogue. City labels are the final component of IANA
// identifiers. Don't infer a population, country or offset from the label.
export function findZones(q: URLSearchParams) {
  const raw = single(q, "search") ?? "";
  const format = single(q, "format") ?? "names";
  if (raw.length > 100 || !["names", "cities"].includes(format))
    invalid("Search by time zone or city with up to 100 characters.");
  const results = searchZones(raw);
  const slice = results.slice(0, countQuery(q, "limit", results.length, 1, 250));
  return format === "cities"
    ? slice.map((timezone) => ({ city: cityLabel(timezone), timezone }))
    : slice;
}
