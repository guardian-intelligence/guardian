import { CalendarError } from "./errors";
import { directoryDocument, meetingDocument, type BookingDocument } from "./bookingDocument";
import { environment, type Environment } from "./store.server";
import { secureCalendarOrigin } from "./ownerSession.server";
import { publicLink } from "./publicLink.server";

const shared = {
  "cache-control": "private, no-store, no-transform",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "x-content-type-options": "nosniff",
};
function safe(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function alternates(doc: BookingDocument) {
  return [
    { href: doc.markdown, type: "text/markdown" },
    ...(doc.slots ? [{ href: doc.slots, type: "application/json" }] : []),
  ];
}
function annotate(html: string, doc: BookingDocument) {
  // Resolve only the fixed shell's closing tags. User-provided text must never
  // be parsed as HTML, a script terminator or a string-replacement pattern.
  const head = [
    '<meta name="description" content="' + safe(doc.description) + '">',
    ...alternates(doc).map(
      (a) => '<link rel="alternate" type="' + a.type + '" href="' + safe(a.href) + '">',
    ),
    '<script type="application/ld+json">' +
      JSON.stringify(doc.schema).replaceAll("<", "\\u003c") +
      "</script>",
  ].join("");
  const summary =
    "<noscript><section><h1>Anveio Calendar</h1><p>" +
    safe(doc.description) +
    "</p>" +
    (doc.fields.length
      ? "<ul>" + doc.fields.map((f) => "<li>" + safe(f) + "</li>").join("") + "</ul>"
      : "") +
    '<a href="' +
    safe(doc.markdown) +
    '">Booking instructions</a>' +
    (doc.slots ? ' · <a href="' + safe(doc.slots) + '">Available times</a>' : "") +
    "</section></noscript>";
  return html
    .replace("</head>", () => head + "</head>")
    .replace("</body>", () => summary + "</body>");
}
function route(path: string) {
  const user = /^\/calendar\/p\/([a-z0-9-]+)(?:\/([a-z0-9-]+)(\.md)?|\/(llms\.txt))?$/.exec(path);
  if (user)
    return {
      path: "/calendar/p/" + user[1] + (user[2] ? "/" + user[2] : ""),
      parts: user[2] ? ["public", user[1]!, user[2]] : ["public", user[1]!],
      text: !!(user[3] || user[4]),
    };
  const invite = /^\/calendar\/i\/([a-f0-9-]{36})(\.md)?$/.exec(path);
  if (invite)
    return { path: "/calendar/i/" + invite[1], parts: ["i", invite[1]!], text: !!invite[2] };
  return;
}
function plain(request: Request, status: number, body: string, markdown = false) {
  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers: {
      ...shared,
      "content-type": (markdown ? "text/markdown" : "text/plain") + "; charset=utf-8",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
export async function calendarDocument(
  request: Request,
  next: () => Promise<Response>,
  override?: Environment,
) {
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const url = new URL(request.url);
  const match = route(url.pathname.replace(/\/$/, ""));
  if (!match)
    return /^(?:\/calendar\/(?:p|i)\/).*(?:\.md|\/llms\.txt)$/.test(url.pathname)
      ? plain(request, 404, "Booking page unavailable.")
      : next();
  let doc: BookingDocument | undefined;
  try {
    const env = override ?? (await environment());
    if (!env) return match.text ? plain(request, 503, "Calendar unavailable.") : next();
    if (env.tenantRoot && !secureCalendarOrigin(request, env))
      return plain(request, 403, "Use this calendar’s origin.");
    if (
      env.local &&
      (url.origin !== env.origin ||
        (request.headers.has("host") && request.headers.get("host") !== url.host))
    )
      return plain(request, 403, "Use this calendar’s origin.");
    // Query strings may contain prefills, email suggestions or routing context.
    // Never copy these into documents or undifferentiated page metadata.
    const data = await env.store.run("snapshot", (s) =>
      publicLink(s, match.parts, env.now?.() ?? Date.now()),
    );
    if ("events" in data) doc = directoryDocument(env.origin, data);
    else if (!("kind" in data)) doc = meetingDocument(env.origin, match.path, data);
  } catch (error) {
    if (!match.text) return next();
    const status = error instanceof CalendarError ? error.status : 503;
    return plain(request, status, "Booking page unavailable.");
  }
  if (!doc) return match.text ? plain(request, 404, "No booking document.") : next();
  if (match.text) return plain(request, 200, doc.body, true);
  const page = await next();
  if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) return page;
  const headers = new Headers(page.headers);
  for (const [field, value] of Object.entries(shared)) headers.set(field, value);
  for (const item of alternates(doc))
    headers.append("link", "<" + item.href + '>; rel="alternate"; type="' + item.type + '"');
  headers.delete("content-length");
  return new Response(request.method === "HEAD" ? null : annotate(await page.text(), doc), {
    headers,
    status: page.status,
  });
}
