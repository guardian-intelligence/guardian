// This module is reached only through the organizer's lazy format dialog.
import { Schema, type Mark, type Node as DocumentNode } from "prosemirror-model";
import { EditorState, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, setBlockType, splitBlockAs, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, undo, redo, undoDepth, redoDepth, closeHistory } from "prosemirror-history";
import {
  descriptionLink,
  paragraphKinds,
  type DescriptionDetails,
  type DescriptionBlocks,
} from "./description";

export type Kind = DescriptionBlocks[number]["kind"];
const schema = new Schema({
  nodes: {
    doc: { content: "line+" },
    line: {
      content: "text*",
      attrs: { kind: { default: "paragraph" } },
      toDOM: (node) => ["p", { "data-kind": node.attrs.kind }, 0],
      parseDOM: [
        {
          tag: "p",
          getAttrs: (el) => {
            const kind = el.getAttribute("data-kind");
            return { kind: paragraphKinds.find((k) => k === kind) ?? "paragraph" };
          },
        },
      ],
    },
    text: { inline: true },
  },
  marks: {
    link: {
      attrs: { href: {} },
      inclusive: false,
      toDOM: (mark) => ["span", { class: "av-text-link", "data-href": mark.attrs.href }, 0],
      parseDOM: [
        {
          tag: "span[data-href]",
          getAttrs: (el) => {
            const href = el.getAttribute("data-href");
            return href && descriptionLink(href) ? { href } : false;
          },
        },
      ],
    },
    bold: { toDOM: () => ["strong", 0], parseDOM: [{ tag: "strong" }, { tag: "b" }] },
    italic: { toDOM: () => ["em", 0], parseDOM: [{ tag: "em" }, { tag: "i" }] },
  },
});
const { line } = schema.nodes;
const { bold, italic, link } = schema.marks;
export const makeBold = toggleMark(bold),
  makeItalic = toggleMark(italic);
export const changeKind = (kind: Kind) => setBlockType(line, { kind });
export { undo, redo };
const split = splitBlockAs((node, end) => {
  const kind: Kind = node.attrs.kind;
  if (kind === "bullet" || kind === "number" || !end) return { type: line, attrs: { kind } };
  return { type: line, attrs: { kind: "paragraph" } };
});
const nextLine: Command = (state, dispatch, view) => {
  const row = state.selection.$from.parent;
  if (!row.content.size && row.attrs.kind !== "paragraph")
    return changeKind("paragraph")(state, dispatch, view);
  return split(state, dispatch, view);
};

export function toEditor({ description, descriptionBlocks }: DescriptionDetails) {
  const rows: DescriptionBlocks =
    descriptionBlocks ??
    description
      .split(/\r\n?|\n/)
      .map((text) => ({ kind: "paragraph", runs: text ? [{ text }] : [] }));
  return schema.node(
    "doc",
    null,
    rows.map((row) =>
      schema.node(
        "line",
        { kind: row.kind },
        row.runs.map((run) => {
          const marks: Mark[] = [];
          if (run.bold) marks.push(bold.create());
          if (run.italic) marks.push(italic.create());
          if (run.href && descriptionLink(run.href)) marks.push(link.create({ href: run.href }));
          return schema.text(run.text, marks);
        }),
      ),
    ),
  );
}
export function fromEditor(doc: DocumentNode): DescriptionBlocks {
  const rows: DescriptionBlocks = [];
  doc.forEach((node) => {
    const runs: DescriptionBlocks[number]["runs"] = [];
    node.forEach((text) => {
      const href = link.isInSet(text.marks)?.attrs.href;
      runs.push({
        text: text.textContent,
        ...(bold.isInSet(text.marks) ? { bold: true } : {}),
        ...(italic.isInSet(text.marks) ? { italic: true } : {}),
        ...(href ? { href } : {}),
      });
    });
    rows.push({ kind: node.attrs.kind, runs });
  });
  return rows;
}
export function tools(state: EditorState) {
  const { from, to, empty, $from, $to } = state.selection;
  const marks = state.storedMarks ?? $from.marks();
  const active = (type: typeof bold) =>
    empty ? !!type.isInSet(marks) : state.doc.rangeHasMark(from, to, type);
  return {
    bold: active(bold),
    italic: active(italic),
    kind: $from.parent.attrs.kind as Kind,
    link: active(link),
    oneLine: $from.sameParent($to),
    undo: undoDepth(state) > 0,
    redo: redoDepth(state) > 0,
  };
}

export type LinkEdit = { from: number; to: number; href: string; label: string };
export function linkEdit(state: EditorState): LinkEdit | undefined {
  const { empty, $from, $to } = state.selection;
  if (!$from.sameParent($to)) return;
  let { from, to } = state.selection;
  const row = $from.parent;
  const index = $from.index();
  const mark =
    link.isInSet(row.maybeChild(index)?.marks ?? []) ??
    (empty ? link.isInSet($from.nodeBefore?.marks ?? []) : undefined);
  if (empty && mark) {
    let start = from - $from.textOffset;
    let i = index;
    if (!mark.isInSet(row.maybeChild(index)?.marks ?? [])) {
      i--;
      start -= row.child(i).nodeSize;
    }
    from = start;
    for (let j = i - 1; j >= 0 && mark.isInSet(row.child(j).marks); j--)
      from -= row.child(j).nodeSize;
    to = start;
    for (let j = i; j < row.childCount && mark.isInSet(row.child(j).marks); j++)
      to += row.child(j).nodeSize;
  }
  return { from, to, href: mark?.attrs.href ?? "", label: state.doc.textBetween(from, to) };
}
export function editLink(edit: LinkEdit, remove = false): Command {
  return (state, dispatch) => {
    const { from, to } = edit;
    const text = edit.label.trim() || edit.href.trim();
    const transaction = closeHistory(state.tr).removeMark(from, to, link);
    if (!remove) {
      if (!descriptionLink(edit.href.trim()) || !text || /[\r\n\0]/.test(text)) return false;
      if (text !== state.doc.textBetween(from, to)) transaction.insertText(text, from, to);
      transaction.addMark(from, from + text.length, link.create({ href: edit.href.trim() }));
    }
    transaction.removeStoredMark(link);
    dispatch?.(transaction.scrollIntoView());
    return true;
  };
}

export function startEditor(
  element: HTMLElement,
  value: DescriptionDetails,
  update: (state: EditorState) => void,
  openLink: () => void,
  pasteError: (message: string) => void,
) {
  const state = EditorState.create({
    doc: toEditor(value),
    plugins: [
      history({ depth: 60 }),
      keymap({
        "Mod-b": makeBold,
        "Mod-i": makeItalic,
        "Mod-k": () => {
          openLink();
          return true;
        },
        "Mod-z": undo,
        "Shift-Mod-z": redo,
        "Mod-y": redo,
        Enter: nextLine,
        "Shift-Enter": nextLine,
      }),
      keymap(baseKeymap),
    ],
  });
  const view = new EditorView(element, {
    state,
    attributes: {
      role: "textbox",
      "aria-multiline": "true",
      "aria-label": "Formatted description",
      spellcheck: "true",
      translate: "no",
    },
    handleDOMEvents: {
      // Never ask a browser to parse clipboard HTML or load its media.
      paste(view, event) {
        const text = event.clipboardData?.getData("text/plain");
        event.preventDefault();
        if (text && text.length > 2000) pasteError("Paste up to 2,000 characters.");
        else if (text) view.pasteText(text);
        return true;
      },
      drop(_view, event) {
        event.preventDefault();
        return true;
      },
    },
    dispatchTransaction(tr) {
      const next = view.state.apply(tr);
      view.updateState(next);
      update(next);
    },
  });
  update(state);
  return view;
}
