import type { Letter } from "~/content/letters";

// Pure text helpers shared by the letter pages, the editor, and the OG card.

function ordinal(n: number): string {
  const teens = n % 100;
  if (teens >= 11 && teens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

// Same ordinal voice everywhere the letter appears, so the index date is the
// same object that opens the full letter. No comma before the year — the
// pages never dated themselves with one.
export function formatLetterDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const month = d.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  return `${month} ${ordinal(d.getUTCDate())} ${d.getUTCFullYear()}`;
}

// The header carries the actual day of the week, computed from the letter's
// date (July 4th, 2036 is a Friday) — the pages always dated themselves with
// it. One hand for the whole header: the writer's script.
export function formatLetterDateWithWeekday(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const weekday = d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return `${weekday}, ${formatLetterDate(iso)}`;
}

// The letter's opening, in plain text. The index renders the real first words
// of the letter, not frontmatter written about it.
export function excerptOf(bodyHtml: string, limit = 360): string {
  const text = bodyHtml
    .replace(/<\/(p|h[1-6]|li|blockquote|pre)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  return lastSpace > limit * 0.7 ? cut.slice(0, lastSpace) : cut;
}

// Only received correspondence opens with a salutation, so only it takes the
// trailing comma. A dispatch's title is a headline being announced, not a
// person being addressed.
export function formatLetterSalutation(letter: Letter): string {
  if (letter.kind !== "correspondence") return letter.title;
  return letter.title.endsWith(",") ? letter.title : `${letter.title},`;
}
