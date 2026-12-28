import { validZone, zones } from "./time";

// Runtime ICU builds can still enumerate older CLDR identifiers. Use one
// current entry per place, but let a query match either name. Keep stored
// identifiers intact. Sources: IANA zone.tab and backward, tzdb 2026f.
// https://data.iana.org/time-zones/tzdb/backward
const renamed: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Coral_Harbour": "America/Atikokan",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};
const previous = new Map(Object.entries(renamed).map(([old, current]) => [current, old]));
function preferred(name: string) {
  const current = Object.hasOwn(renamed, name) ? renamed[name] : undefined;
  return current && validZone(current) ? current : name;
}
const clean = (s: string) => s.toLowerCase().replaceAll("_", " ").trim();
export const cityLabel = (name: string) => name.split("/").at(-1)!.replaceAll("_", " ");
function terms(name: string) {
  return { key: clean(name), label: clean(cityLabel(name)) };
}
function entry(name: string) {
  const old = previous.get(name) ?? renamed[name];
  return { name, keys: old && typeof old === "string" ? [terms(name), terms(old)] : [terms(name)] };
}
const entries = [...new Set(zones.map(preferred))].map(entry);
export function searchZones(raw: string, selected?: string) {
  const search = clean(raw);
  const preferredValue = selected && preferred(selected);
  // Even older zone data, fixed offsets or device-only identifiers must
  // remain selectable when editing a schedule.
  const items = preferredValue
    ? [entry(preferredValue), ...entries.filter((x) => x.name !== preferredValue)]
    : entries;
  const name = (item: ReturnType<typeof entry>) =>
    item.name === preferredValue && selected ? selected : item.name;
  if (!search) return items.map(name);
  function rank({ key, label }: ReturnType<typeof terms>) {
    return key === search || label === search
      ? 0
      : label.startsWith(search)
        ? 1
        : label.includes(search)
          ? 2
          : key.includes(search)
            ? 3
            : 4;
  }
  return items
    .map((item) => ({ item, rank: Math.min(...item.keys.map(rank)) }))
    .filter((v) => v.rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .map((v) => name(v.item));
}
