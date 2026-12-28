import * as v from "valibot";
import { invalid } from "./errors";

// A small document shared by the editor, public page and API. It cannot
// express raw HTML, remote media, CSS, scripts or editor plugin state.
export const paragraphKinds = ["paragraph", "heading", "subheading", "bullet", "number"] as const;
const text = (max: number) =>
  v.pipe(
    v.string(),
    v.minLength(1),
    v.maxLength(max),
    v.check((s) => !/[\r\n\0]/.test(s)),
  );
export const descriptionBlocksSchema = v.pipe(
  v.array(
    v.strictObject({
      kind: v.picklist(paragraphKinds),
      runs: v.pipe(
        v.array(
          v.strictObject({
            text: text(2000),
            bold: v.optional(v.boolean()),
            italic: v.optional(v.boolean()),
            href: v.optional(text(500)),
          }),
        ),
        v.maxLength(200),
      ),
    }),
  ),
  v.minLength(1),
  v.maxLength(80),
);
export type DescriptionBlocks = v.InferOutput<typeof descriptionBlocksSchema>;
export type DescriptionDetails = {
  description: string;
  descriptionBlocks?: DescriptionBlocks | null | undefined;
};
export function descriptionLink(value: string) {
  if (value.length > 500 || !/^https:\/\//i.test(value) || /[\\\s\p{Cc}]/u.test(value))
    return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}
// Include link destinations once even if their label has several styles.
// Calendar exports and clients that only read strings keep this fallback.
export function descriptionText(blocks: DescriptionBlocks) {
  let number = 0;
  return blocks
    .map(({ kind, runs }) => {
      number = kind === "number" ? number + 1 : 0;
      let line = kind === "bullet" ? "• " : number ? number + ". " : "";
      let label = "";
      for (const [index, run] of runs.entries()) {
        line += run.text;
        if (!run.href) continue;
        label += run.text;
        if (runs[index + 1]?.href === run.href) continue;
        if (label.trim() !== run.href) line += " (" + run.href + ")";
        label = "";
      }
      return line;
    })
    .join("\n")
    .trim();
}
export function descriptionIssue(blocks: DescriptionBlocks) {
  if (blocks.length > 80) return "Use up to 80 lines.";
  let runs = 0;
  let length = 0;
  for (const row of blocks)
    for (const run of row.runs) {
      if (++runs > 200) return "Use up to 200 text segments.";
      length += run.text.length;
      if (length > 2000 || /[\r\n\0]/.test(run.text))
        return "Use up to 2,000 characters and separate lines.";
      if (run.href !== undefined && !descriptionLink(run.href))
        return "Enter an HTTPS link without sign-in details in the address.";
    }
  if (new TextEncoder().encode(JSON.stringify(blocks)).length > 24576)
    return "Simplify the formatting or shorten the links.";
  if (descriptionText(blocks).length > 2000)
    return "Use up to 2,000 characters including link addresses.";
  return "";
}
export function applyDescription(value: DescriptionDetails) {
  if (!value.descriptionBlocks) return;
  const issue = descriptionIssue(value.descriptionBlocks);
  if (issue) invalid(issue);
  value.description = descriptionText(value.descriptionBlocks);
  if (!value.description) value.descriptionBlocks = null;
}
