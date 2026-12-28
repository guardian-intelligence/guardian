// Form fields, JS slice and Valibot share UTF-16 length limits. End on a
// complete user-perceived character. Earlier versions could cut an emoji
// in two and make encodeURIComponent throw while rendering a receipt.
const parts =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : undefined;
export const unpaired = /[\ud800-\udfff]/u;
export function displayText(value: string) {
  return unpaired.test(value) ? value.replace(/[\ud800-\udfff]/gu, "\uFFFD") : value;
}
export function clipText(value: string, limit: number) {
  if (limit <= 0) return "";
  const text = displayText(value);
  if (text.length <= limit) return text;
  const cluster = parts?.segment(text).containing(limit);
  if (cluster) return text.slice(0, cluster.index);
  // Older browsers can still avoid splitting a surrogate pair.
  return text.slice(0, limit).replace(/[\ud800-\udbff]$/u, "");
}
export function initial(value: string) {
  const text = displayText(value);
  return parts?.segment(text).containing(0)?.segment ?? Array.from(text)[0] ?? "";
}
