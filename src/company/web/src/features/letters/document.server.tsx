import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deployMetaTags } from "@guardian/telemetry/server-deploy-meta";
import { LETTERS_META, type Letter } from "~/content/letters";
import { excerptOf, formatLetterSalutation } from "~/features/letters/format";
import {
  closed,
  LetterArticle,
  LettersContents,
  SheetHead,
  TitleLines,
} from "~/features/letters/sheet";
import { SHEET_PAPER } from "~/features/letters/sheet-tokens";
import sheetCss from "~/features/letters/sheet.css?inline";
import { canonicalLink, ogMeta, SITE_URL, type MetaTag } from "~/lib/head";
import { faviconLinks } from "~/lib/stage-favicons";

// The public letter pages, served as finished documents: one HTML response
// with its stylesheet inlined, one font, no client script beyond the
// page-view beacon below. Nothing hydrates; the markup is the page. That is
// the whole performance budget (perf/letters-budget.mjs measures it against
// the same words as bare HTML) and what keeps the page plain to read for
// crawlers, archives, and agents.

export const LETTERS_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400";

// Typographer's quotes for the served page. Applied to text between tags
// only, and never inside code, so markup and literals are untouched. The
// store keeps what the author typed.
export function curlQuotes(html: string): string {
  let verbatim = 0;
  return html.replace(/(<[^>]*>)|([^<]+)/g, (_match, tag: string | undefined, text: string) => {
    if (tag) {
      if (/^<(pre|code)\b/i.test(tag)) verbatim += 1;
      else if (/^<\/(pre|code)\b/i.test(tag)) verbatim = Math.max(0, verbatim - 1);
      return tag;
    }
    if (verbatim > 0) return text;
    return text
      .replace(/(^|[\s(\[{—–-])(&quot;|")/g, "$1“")
      .replace(/&quot;|"/g, "”")
      .replace(/(^|[\s(\[{—–-])(&#39;|')/g, "$1‘")
      .replace(/&#39;|'/g, "’");
  });
}

// No paragraph ends on a line of one word: its last two words are bound
// together. A span rather than a no-break space, so a hyphenated last word
// cannot break at its hyphen either. Paragraphs that end inside markup
// (a link, emphasis) are left as they are.
export function tieLastWords(html: string): string {
  return html.replace(
    /(<p>(?:(?!<\/p>)[\s\S])*?)([^\s<>]+ [^\s<>]+)(<\/p>)/g,
    (match, head: string, tail: string, close: string) =>
      /[^\s>]$/.test(head) ? match : `${head}<span class="sheet-tie">${tail}</span>${close}`,
  );
}

// Structured provenance for the record, invisible to the reader: the real
// author, the author's own note of context, and the date the letter wears
// (its dateline may be set in another time). Crawlers, archives, and search
// parse this; no reader sees it.
function letterJsonLd(letter: Letter): string {
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: letter.title,
    url: `${SITE_URL}/letters/${letter.slug}`,
    inLanguage: "en",
    temporalCoverage: letter.publishedAt,
    isPartOf: { "@type": "CreativeWorkSeries", name: "Letters", url: `${SITE_URL}/letters` },
    publisher: { "@type": "Organization", name: "Guardian Intelligence", url: SITE_URL },
  };
  if (letter.author) {
    const person: Record<string, unknown> = { "@type": "Person", name: letter.author };
    if (letter.authorTitle) person["jobTitle"] = letter.authorTitle;
    data["author"] = person;
  }
  if (letter.description) data["description"] = letter.description;
  if (letter.note) data["abstract"] = letter.note;
  // "<" never appears raw inside the script element.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

// The page view, reported to the same-origin analytics ingest the rest of
// the site's beacon uses (@guardian/telemetry beacon.ts is the wire format).
// Sent once the page has loaded and only while it is actually shown, so it
// never competes with the text for the network.
function beaconScript(events: readonly string[]): string {
  return (
    `addEventListener("load",()=>{if(document.prerendering)return;` +
    `const t=String(Date.now()),m=document.querySelector('meta[name="guardian:image"]'),` +
    `r=(/@sha256:([0-9a-f]{12})/.exec(m?m.content:"")||[])[1],` +
    `e=${JSON.stringify(events)}.map(n=>({name:n,path:location.pathname,` +
    `referrer:document.referrer||void 0,eventAtUnixMs:t,release:r}));` +
    `fetch("/api/events/guardian.analytics.v1.EventService/Publish",{method:"POST",` +
    `headers:{"content-type":"application/json"},keepalive:true,` +
    `body:JSON.stringify({sentAtUnixMs:t,events:e})}).catch(()=>{})})`
  );
}

interface DocumentInput {
  readonly meta: readonly MetaTag[];
  readonly canonicalPath?: string;
  readonly jsonLd?: string;
  readonly noindex?: boolean;
  readonly events?: readonly string[];
  readonly here?: "letters" | undefined;
  readonly children: ReactNode;
}

function Document({ meta, canonicalPath, jsonLd, noindex, events, here, children }: DocumentInput) {
  const title = meta.find((tag) => tag.title)?.title ?? LETTERS_META.title;
  const deploy = deployMetaTags();
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <meta name="theme-color" content={SHEET_PAPER} />
        <meta property="og:site_name" content="Guardian" />
        {meta
          .filter((tag) => !tag.title)
          .map((tag) =>
            tag.property ? (
              <meta key={tag.property} property={tag.property} content={tag.content} />
            ) : (
              <meta key={tag.name} name={tag.name} content={tag.content} />
            ),
          )}
        {deploy.map((tag) => (
          <meta key={tag.name} name={tag.name} content={tag.content} />
        ))}
        {noindex && !deploy.some((tag) => tag.name === "robots") ? (
          <meta name="robots" content="noindex" />
        ) : null}
        {canonicalPath ? <link {...canonicalLink(canonicalPath)} /> : null}
        {faviconLinks().map((link) => (
          <link key={link.rel} {...link} />
        ))}
        <link rel="sitemap" type="application/xml" href="/sitemap.xml" />
        <link
          rel="preload"
          href="/fonts/Vindication.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <style dangerouslySetInnerHTML={{ __html: sheetCss }} />
        {jsonLd ? (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
        ) : null}
      </head>
      <body className="sheet">
        <SheetHead here={here} />
        <main id="main">{children}</main>
        {events ? <script dangerouslySetInnerHTML={{ __html: beaconScript(events) }} /> : null}
      </body>
    </html>
  );
}

function respond(document: ReactNode, status: number, cacheControl: string): Response {
  return new Response(`<!doctype html>${renderToStaticMarkup(document)}`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": cacheControl },
  });
}

export function lettersIndexResponse(letters: readonly Letter[]): Response {
  return respond(
    <Document
      meta={ogMeta({
        slug: "letters",
        title: LETTERS_META.title,
        description: LETTERS_META.description,
        path: "/letters",
      })}
      canonicalPath="/letters"
      events={["company.route_view"]}
      here="letters"
    >
      <LettersContents letters={letters} />
    </Document>,
    200,
    LETTERS_CACHE_CONTROL,
  );
}

export function letterResponse(letter: Letter): Response {
  const path = `/letters/${letter.slug}`;
  return respond(
    <Document
      meta={ogMeta({
        slug: `letter/${letter.slug}`,
        title: `${letter.title} — Guardian`,
        // What the link says about itself on X, LinkedIn, and in search. A
        // letter that declares no description is described by its own
        // opening words.
        description: letter.description || excerptOf(letter.bodyHtml, 200),
        type: "article",
        path,
        imageFormat: "png",
      })}
      canonicalPath={path}
      jsonLd={letterJsonLd(letter)}
      events={["company.route_view", "company.letter.view"]}
    >
      <LetterArticle letter={letter}>
        <div
          className="sheet-text"
          dangerouslySetInnerHTML={{ __html: tieLastWords(curlQuotes(letter.bodyHtml)) }}
        />
      </LetterArticle>
    </Document>,
    200,
    LETTERS_CACHE_CONTROL,
  );
}

// A miss is never cached: a just-published letter's URL would otherwise stay
// dead at the edge for the whole TTL.
export function letterNotFoundResponse(): Response {
  return respond(
    <Document meta={[{ title: "Letters — Guardian" }]} noindex>
      <header className="sheet-title">
        <h1>No such letter.</h1>
        <p>
          <a href="/letters">The letters that were written</a>
        </p>
      </header>
    </Document>,
    404,
    "no-store",
  );
}

// The share card, as a page: 1200×630 of the same sheet, set in the same
// type. scripts/render-letter-og.mjs photographs it into public/og-png, the
// raster X and LinkedIn require.
export function letterCardResponse(letter: Letter): Response {
  const title = letter.kind === "dispatch" ? closed(letter.title) : formatLetterSalutation(letter);
  return respond(
    <Document meta={[{ title: `${letter.title} — card` }]} noindex>
      <style
        dangerouslySetInnerHTML={{
          __html:
            ".sheet{padding:0;font-size:30px}.sheet-head{display:none}" +
            ".sheet main{display:flex;width:1200px;max-width:none;height:630px;padding:0 90px;" +
            "flex-direction:column;justify-content:center}" +
            ".sheet-title{margin:0}.sheet h1{font-size:2.05em;line-height:1.22}",
        }}
      />
      <header className="sheet-title">
        <h1>
          <TitleLines title={title} />
        </h1>
        <p className="sheet-date">Letters from Guardian · guardianintelligence.org</p>
      </header>
    </Document>,
    200,
    "no-store",
  );
}
