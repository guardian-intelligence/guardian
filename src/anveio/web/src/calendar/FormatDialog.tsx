import { useRef, useState, useEffect } from "react";
import type { Command, EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { Bold, Italic, Link2, Undo2, Redo2, Check } from "lucide-react";
import {
  changeKind,
  editLink,
  fromEditor,
  linkEdit,
  makeBold,
  makeItalic,
  redo,
  startEditor,
  tools,
  undo,
  type Kind,
  type LinkEdit,
} from "./descriptionEditing";
import type { DescriptionValue } from "./DescriptionField";
import {
  paragraphKinds,
  descriptionLink,
  descriptionText,
  descriptionIssue,
  type DescriptionDetails,
} from "./description";
import { ErrorLine } from "./ui";
import "prosemirror-view/style/prosemirror.css";

const names: Record<Kind, string> = {
  paragraph: "Paragraph",
  heading: "Heading",
  subheading: "Subheading",
  bullet: "Bullet list",
  number: "Numbered list",
};
type Props = {
  value: DescriptionDetails;
  close: () => void;
  save: (next: DescriptionValue) => void;
};

export default function FormatDialog({ value, close, save }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const initial = useRef(value);
  const view = useRef<EditorView | null>(null);
  const [state, update] = useState<EditorState>();
  const [link, edit] = useState<LinkEdit>();
  const [problem, report] = useState("");
  function openLink() {
    if (!view.current) return;
    const item = linkEdit(view.current.state);
    if (!item) {
      report("Choose text on a single line for a link.");
      return;
    }
    report("");
    edit(item);
  }
  useEffect(() => {
    const current = startEditor(
      root.current!,
      initial.current,
      (next) => {
        update(next);
        report("");
      },
      openLink,
      report,
    );
    view.current = current;
    current.dom.setAttribute("autofocus", "");
    current.focus();
    return () => {
      current.destroy();
      view.current = null;
    };
  }, []);
  const linking = !!link;
  useEffect(() => {
    view.current?.setProps({ editable: () => !linking });
    if (!linking) view.current?.focus();
  }, [linking]);
  const mode = state ? tools(state) : undefined;
  const blocks = state ? fromEditor(state.doc) : [];
  const description = descriptionText(blocks);
  const issue = descriptionIssue(blocks);
  function run(command: Command) {
    const editor = view.current;
    if (!editor) return;
    command(editor.state, editor.dispatch, editor);
    editor.focus();
  }
  function dismiss() {
    edit(undefined);
    report("");
  }
  function apply(remove = false) {
    if (!link) return;
    if (!remove && !descriptionLink(link.href.trim())) {
      report("Enter an HTTPS link without sign-in details in the address.");
      return;
    }
    run(editLink(link, remove));
    dismiss();
  }
  const actions = [
    { name: "Bold", active: mode?.bold, action: () => run(makeBold), Icon: Bold },
    { name: "Italic", active: mode?.italic, action: () => run(makeItalic), Icon: Italic },
    { name: "Link", active: mode?.link, action: openLink, Icon: Link2, disabled: !mode?.oneLine },
    { name: "Undo", action: () => run(undo), Icon: Undo2, disabled: !mode?.undo },
    { name: "Redo", action: () => run(redo), Icon: Redo2, disabled: !mode?.redo },
  ];
  const formatted = blocks.some(
    (row) => row.kind !== "paragraph" || row.runs.some((r) => r.href || r.bold || r.italic),
  );
  const plain = { description, descriptionBlocks: null };
  return (
    <div className="av-stack">
      <div className="av-edit-description">
        <div role="group" aria-label="Format text" className="av-format-bar">
          <select
            aria-label="Line style"
            disabled={linking}
            value={mode?.kind ?? "paragraph"}
            onChange={(e) => run(changeKind(e.target.value as Kind))}
          >
            {paragraphKinds.map((kind) => (
              <option key={kind} value={kind}>
                {names[kind]}
              </option>
            ))}
          </select>
          <div className="av-actions">
            {actions.map(({ name, action, Icon, active, disabled }) => (
              <button
                key={name}
                type="button"
                className="quiet av-icon"
                aria-label={name}
                title={name}
                aria-pressed={active}
                disabled={linking || disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={action}
              >
                <Icon />
              </button>
            ))}
          </div>
        </div>
        <div ref={root} />
      </div>
      {link ? (
        <form
          className="av-stack av-subgroup"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              dismiss();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <label>
            Link text
            <input
              maxLength={2000}
              placeholder="Use the web address"
              value={link.label}
              onChange={(e) => edit({ ...link, label: e.target.value })}
            />
          </label>
          <label>
            Web address
            <input
              value={link.href}
              autoFocus
              placeholder="https://"
              autoComplete="off"
              maxLength={500}
              inputMode="url"
              onChange={(e) => {
                report("");
                edit({ ...link, href: e.target.value });
              }}
            />
          </label>
          <ErrorLine>{problem}</ErrorLine>
          <div className="av-actions end av-format-actions">
            {link.to > link.from && (mode?.link || (state && linkEdit(state)?.href)) && (
              <button type="button" className="quiet danger" onClick={() => apply(true)}>
                Unlink
              </button>
            )}
            <button type="button" className="quiet" onClick={dismiss}>
              Back
            </button>
            <button className="primary" disabled={!link.href.trim()}>
              Apply link
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="av-row">
            <small>Pastes as plain text</small>
            <small>{description.length} / 2,000</small>
          </div>
          <ErrorLine>{issue || problem}</ErrorLine>
          <div className="av-actions end av-format-actions">
            {formatted && (
              <button
                type="button"
                className="quiet"
                disabled={!!issue}
                onClick={() => save(plain)}
              >
                Remove formatting
              </button>
            )}
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={!state || !!issue}
              onClick={() =>
                save(formatted && description ? { description, descriptionBlocks: blocks } : plain)
              }
            >
              <Check />
              Apply
            </button>
          </div>
        </>
      )}
    </div>
  );
}
