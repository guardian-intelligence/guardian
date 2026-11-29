import type { ReactNode } from "react";
import type { Letter } from "~/content/letters";
import {
  excerptOf,
  formatLetterDateWithWeekday,
  formatLetterSalutation,
} from "~/features/letters/format";

// The letter page's markup, styled entirely by sheet.css. These components
// hold no state and no effects: the public pages render them to a static
// document on the server (document.server.tsx) and the editor renders the
// same ones around its editable body, so what is edited is what is served.

const AUTHOR = { name: "Shovon Hasan", title: "Founder of Guardian" } as const;

export function SheetHead({ here }: { readonly here?: "letters" | undefined }) {
  return (
    <header className="sheet-head">
      <a className="sheet-skip" href="#main">
        Skip to the text
      </a>
      <a href="/letters" aria-current={here === "letters" ? "page" : undefined}>
        Letters
      </a>
      <a href="/">Guardian</a>
    </header>
  );
}

// Words a title page sets small on a line of their own, between the lines
// that carry the weight.
const SMALL_WORDS = new Set([
  "a",
  "an",
  "and",
  "for",
  "in",
  "is",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

// "The Coding Agent is the Next Smartphone" → The Coding Agent / is the /
// Next Smartphone. Only runs strictly inside the title are set apart, so a
// title never opens or closes on a small line.
export function TitleLines({ title }: { readonly title: string }) {
  const words = title.split(/\s+/).filter(Boolean);
  const parts: { readonly small: boolean; readonly words: string[] }[] = [];
  words.forEach((word, index) => {
    const inside = index > 0 && index < words.length - 1;
    const small = inside && SMALL_WORDS.has(word.toLowerCase());
    const last = parts[parts.length - 1];
    if (last && last.small === small) last.words.push(word);
    else parts.push({ small, words: [word] });
  });
  return (
    <>
      {parts.map((part, index) => {
        const text = part.words.join(" ");
        return part.small ? <i key={index}> {text} </i> : <span key={index}>{text}</span>;
      })}
    </>
  );
}

export function closed(text: string): string {
  return /[.,!?…]$/.test(text) ? text : `${text}.`;
}

export function LetterTitle({ letter }: { readonly letter: Letter }) {
  // A dispatch is the author's own and is signed on its title page. Received
  // correspondence opens on its salutation and names no one.
  const dispatch = letter.kind === "dispatch";
  const title = dispatch ? closed(letter.title) : formatLetterSalutation(letter);
  return (
    <header className="sheet-title">
      <h1>
        <TitleLines title={title} />
      </h1>
      {dispatch ? (
        <p className="sheet-by">
          By <span>{letter.author || AUTHOR.name}</span>,
          <br />
          {closed(letter.authorTitle || AUTHOR.title)}
        </p>
      ) : null}
      <p className="sheet-date">
        <time dateTime={letter.publishedAt}>
          {closed(formatLetterDateWithWeekday(letter.publishedAt))}
        </time>
      </p>
    </header>
  );
}

function roman(year: number): string {
  const numerals: readonly (readonly [number, string])[] = [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  let rest = year;
  let out = "";
  for (const [value, numeral] of numerals) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

export function LetterImprint({ letter }: { readonly letter: Letter }) {
  const year = Number(letter.publishedAt.slice(0, 4));
  return (
    <footer className="sheet-imprint">
      {letter.kind === "correspondence" ? <span className="sheet-struck" aria-hidden /> : null}
      <p className="sheet-finis">Finis.</p>
      <p>
        Seattle:
        <br />
        Printed for Guardian Intelligence. <span title={String(year)}>{roman(year)}.</span>
      </p>
      <a href="/letters">More letters</a>
    </footer>
  );
}

export function LetterArticle({
  letter,
  children,
}: {
  readonly letter: Letter;
  readonly children: ReactNode;
}) {
  return (
    <article>
      <LetterTitle letter={letter} />
      {children}
      <LetterImprint letter={letter} />
    </article>
  );
}

export function LettersContents({ letters }: { readonly letters: readonly Letter[] }) {
  return (
    <>
      <header className="sheet-title">
        <h1>Letters.</h1>
        <p>
          Long-form from Guardian,
          <br />
          published when we have something to say.
        </p>
      </header>
      <ol className="sheet-contents" reversed>
        {letters.map((letter) => {
          const excerpt = excerptOf(letter.bodyHtml);
          return (
            <li key={letter.slug} className="sheet-entry">
              <article>
                <h2>
                  <a href={`/letters/${letter.slug}`}>
                    {letter.kind === "dispatch" ? letter.title : formatLetterSalutation(letter)}
                  </a>
                </h2>
                <time dateTime={letter.publishedAt}>
                  {closed(formatLetterDateWithWeekday(letter.publishedAt))}
                </time>
                {excerpt ? <p>{excerpt}…</p> : null}
              </article>
            </li>
          );
        })}
      </ol>
    </>
  );
}
