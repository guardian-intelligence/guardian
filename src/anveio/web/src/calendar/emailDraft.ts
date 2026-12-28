import type { suggestions } from "./emailSuggestions";

// RFC 2047 encoded words must each represent whole characters. Leave
// room for the "Subject: " prefix even on the first folded header line.
const encoder = new TextEncoder();
function base64(text: string) {
  const bytes = encoder.encode(text);
  let raw = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(raw);
}
function subject(title: string) {
  const words: string[] = [];
  let chunk = "";
  for (const ch of title.replace(/\s+/g, " ")) {
    if (encoder.encode(chunk + ch).length > 39) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  words.push(chunk);
  return words.map((part) => "=?UTF-8?B?" + base64(part) + "?=").join("\r\n ");
}
export type LocalMessage = { subject: string; text: string; html: string; attachment?: string };

// Reviewable local MIME only. No addressee, sender or transport.
// Calendar attachments are plain snapshots without scheduling commands.
export function messageDraft(preview: LocalMessage) {
  const top = ["X-Unsent: 1", "MIME-Version: 1.0", "Subject: " + subject(preview.subject)];
  const boundary = "=_Anveio_Calendar_Options";
  function part(kind: string, content: string) {
    const lines = base64(content.replace(/\r?\n/g, "\r\n")).match(/.{1,76}/g) ?? [];
    return [
      "--" + boundary,
      "Content-Type: text/" + kind + "; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      ...lines,
    ];
  }
  const alternatives = [
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    "",
    ...part("plain", preview.text),
    ...part(
      "html",
      '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>' +
        preview.html +
        "</body></html>",
    ),
    "--" + boundary + "--",
    "",
  ];
  if (!preview.attachment) return [...top, ...alternatives].join("\r\n");
  const outer = "=_Anveio_Meeting_Update";
  const content = base64(preview.attachment).match(/.{1,76}/g) ?? [];
  return [
    ...top,
    'Content-Type: multipart/mixed; boundary="' + outer + '"',
    "",
    "--" + outer,
    ...alternatives,
    "--" + outer,
    'Content-Type: text/calendar; charset=UTF-8; name="anveio.ics"',
    'Content-Disposition: attachment; filename="anveio.ics"',
    "Content-Transfer-Encoding: base64",
    "",
    ...content,
    "--" + outer + "--",
    "",
  ].join("\r\n");
}
export function invitationDraft(preview: ReturnType<typeof suggestions>) {
  return messageDraft({
    ...preview,
    subject: "Choose a time for " + (preview.headers[0] ?? "a meeting"),
  });
}
export function downloadDraft(preview: ReturnType<typeof suggestions>) {
  saveDraft(invitationDraft(preview), "anveio-time-options.eml");
}
export function downloadUpdate(preview: LocalMessage) {
  saveDraft(messageDraft(preview), "anveio-booking.eml");
}
function saveDraft(text: string, filename: string) {
  const blob = new Blob([text], { type: "message/rfc822" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}
