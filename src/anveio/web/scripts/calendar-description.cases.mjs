import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MeetingDescription } from "../src/calendar/MeetingDescription";
import { descriptionIssue, descriptionText } from "../src/calendar/description";
import { EditorState, TextSelection } from "prosemirror-state";
import { linkEdit, editLink, fromEditor, toEditor } from "../src/calendar/descriptionEditing";
import { calendarFile } from "../src/calendar/ical";
export default function descriptionCases({ makeInvite, ok, call, post, booking, event, request }) {
  const href = "https://guide.example.test/visit?room=2&level=1";
  const row = (kind, text) => ({ kind, runs: [{ text }] });
  const blocks = [
    row("heading", "Agenda"),
    {
      kind: "paragraph",
      runs: [
        { text: "Visit " },
        { text: "our ", bold: true, href },
        { text: "guide", italic: true, href },
      ],
    },
    row("bullet", "Bring a sketch"),
    row("bullet", "No photo ID needed"),
    row("number", "Check in"),
    row("number", "Join us"),
    { kind: "paragraph", runs: [] },
    row("number", "Ask for help"),
  ];
  const text =
    "Agenda\nVisit our guide (" +
    href +
    ")\n• Bring a sketch\n• No photo ID needed\n1. Check in\n2. Join us\n\n1. Ask for help";
  const render = (value, preview = false) =>
    renderToStaticMarkup(createElement(MeetingDescription, { value, preview }));
  describe("meeting description formatting", () => {
    it("round-trips formatting, blank lines and links across multiple marks without serializing HTML", () => {
      const doc = toEditor({ description: text, descriptionBlocks: blocks });
      expect(fromEditor(doc)).toEqual(blocks);
      expect(fromEditor(toEditor({ description: "One\r\n\r\ntwo" }))).toEqual([
        row("paragraph", "One"),
        { kind: "paragraph", runs: [] },
        row("paragraph", "two"),
      ]);
      const linkDoc = toEditor({
        description: "",
        descriptionBlocks: [
          {
            kind: "paragraph",
            runs: [
              { text: "Our ", href, bold: true },
              { text: "guide", href, italic: true },
            ],
          },
        ],
      });
      for (const pos of [1, 3, 5, 8, 10]) {
        const state = EditorState.create({
          doc: linkDoc,
          selection: TextSelection.create(linkDoc, pos),
        });
        const edit = linkEdit(state);
        expect(edit).toMatchObject({ from: 1, to: 10, label: "Our guide", href });
        expect(editLink({ ...edit, href: "javascript:ignored" })(state)).toBe(false);
        let result = state;
        expect(
          editLink(edit, true)(state, (tr) => {
            result = state.apply(tr);
          }),
        ).toBe(true);
        expect(fromEditor(result.doc)[0].runs).toEqual([
          { text: "Our ", bold: true },
          { text: "guide", italic: true },
        ]);
      }
    });
    it("projects structured lines safely and keeps only text in calendar copies and bookings", async () => {
      expect(descriptionText(blocks)).toBe(text);
      const e = await makeInvite({ descriptionBlocks: blocks });
      expect(e.description).toBe(text);
      const guest = await ok("i/" + e.id);
      expect(guest.descriptionBlocks).toEqual(blocks);
      const markup = render(guest);
      expect(markup).toContain("<strong>our </strong><em>guide</em>");
      expect(markup).toContain('rel="noopener noreferrer nofollow"');
      expect(markup).toContain("<ul><li>Bring a sketch</li>");
      expect(markup.match(/<a /g)).toHaveLength(1);
      expect(render(guest, true)).not.toContain("<a ");
      const b = await post("bookings", booking(e.id));
      expect(b.description).toContain(text);
      expect(b).not.toHaveProperty("descriptionBlocks");
      expect(calendarFile(b).replace(/\r\n /g, "")).toContain(href);
      expect(JSON.stringify(await ok("!workspace?view=composer&template=" + e.id))).not.toContain(
        "guide.example",
      );
    });
    it("keeps rich data when changing unrelated fields and clears links on a plain patch", async () => {
      const e = await post("!event-types", { ...event, descriptionBlocks: blocks });
      const path = "!event-types/" + e.id;
      expect((await ok(path, "PATCH", { title: "Tuesday" })).descriptionBlocks).toEqual(blocks);
      const changed = await ok(path, "PATCH", { description: "Replacement" });
      expect(changed.description).toBe("Replacement");
      expect(changed.descriptionBlocks).toBeNull();
      expect(JSON.stringify(await ok("public/anveio/design-review"))).not.toContain(
        "guide.example",
      );
      const updates = await ok(path, "PATCH", { descriptionBlocks: [row("paragraph", "Next")] });
      expect(updates.description).toBe("Next");
      expect((await ok(path, "PATCH", { descriptionBlocks: null })).description).toBe("Next");
    });
    it("preserves a formatted draft and checks the fallback after expanding links", async () => {
      const path = "!me/invite-draft";
      const data = (descriptionBlocks) => ({
        invitation: { ...request, organizerName: "Anveio", holdOptions: true, descriptionBlocks },
        day: "2027-01-04",
        h24: true,
      });
      const saved = await ok(path, "PUT", data(blocks), { "If-Match": "0" });
      expect(saved.draft.contents.invitation).toMatchObject({
        description: text,
        descriptionBlocks: blocks,
      });
      expect(
        (
          await call(
            path,
            "PUT",
            data([{ kind: "paragraph", runs: [{ text: "x".repeat(1999), href }] }]),
            { "If-Match": "1" },
          )
        ).status,
      ).toBe(422);
      expect((await ok(path)).draft).toEqual(saved.draft);
    });
    it("rejects markup fields, excessive sizes, control characters and unsupported URLs", async () => {
      for (const descriptionBlocks of [
        [],
        [row("iframe", "x")],
        [row("heading", "foo\nbar")],
        [{ kind: "paragraph", runs: [{ text: "ok", html: "<img>" }] }],
        Array.from({ length: 81 }, () => row("paragraph", "a")),
        Array.from({ length: 2 }, () => ({
          kind: "paragraph",
          runs: Array.from({ length: 101 }, () => ({ text: "a" })),
        })),
        ...[
          "data:text/plain,text",
          "javascript:run()",
          "http://insecure.example.test",
          "https://user@private.example.test",
          "https://bad.test/bad path",
          "https://host.test/\u0001",
          "https:\\bad\\test",
          "//elsewhere.example.test/",
        ].map((url) => [{ kind: "paragraph", runs: [{ text: "read", href: url }] }]),
      ])
        expect((await call("!invites", "POST", { ...request, descriptionBlocks })).status).toBe(
          422,
        );
      expect(
        descriptionIssue([
          {
            kind: "paragraph",
            runs: Array.from({ length: 180 }, () => ({ text: "t", href: href + "a".repeat(200) })),
          },
        ]),
      ).toMatch(/Simplify/);
    });
    it("renders pasted tags and legacy markdown literally and never injects raw links", () => {
      const description =
        '<img src="https://outside.example.test/image"><script>bad()</script>**literal**';
      for (const value of [
        { description },
        { description, descriptionBlocks: [row("paragraph", description)] },
        {
          description,
          descriptionBlocks: [
            { kind: "heading", runs: [{ text: description, href: "javascript:bad()" }] },
          ],
        },
      ]) {
        const result = render(value);
        expect(result).not.toMatch(/<img|<script|<a |<strong>/);
        expect(result).toContain("&lt;img");
        expect(result).toContain("**literal**");
      }
    });
  });
}
