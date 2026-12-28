import { appearance, visibleLayouts } from "./appearance";
import { useState } from "react";
import { Braces, PanelBottom, MousePointer2, Mail, ArrowLeft, ChevronRight } from "lucide-react";
import { local } from "./client";
import type { LinkContext, EventType } from "./model";
import { CopyButton, Modal } from "./ui";
import { EmailPicker } from "./EmailPicker";
import { escapeHtml } from "./emailSuggestions";
import { contrast } from "./embedding";

const choices = [
  ["inline", "Inline embed", "Show the scheduler inside a web page.", Braces],
  [
    "floating",
    "Floating pop-up button",
    "Keep a booking button in the corner of your site.",
    PanelBottom,
  ],
  ["click", "Pop up via element click", "Open the scheduler from your own button.", MousePointer2],
  ["email", "Email embed", "Offer selected times in a message.", Mail],
] as const;
type Mode = (typeof choices)[number][0];

export function EmbedBuilder(props: {
  event: EventType;
  data: LinkContext;
  url: string;
  refresh: () => void;
  close: () => void;
}) {
  const { event, url, close } = props;
  const [mode, setMode] = useState<Mode>();
  const [theme, setTheme] = useState(appearance(props.data.profile).theme);
  const layouts = visibleLayouts(event, props.data.profile);
  const [accent, setAccent] = useState("#0c604e");
  const [side, setSide] = useState("right");
  const [layout, setLayout] = useState(layouts[0]!);
  const [label, setLabel] = useState("Book a meeting");
  const [preview, setPreview] = useState(false);
  const title = choices.find(([key]) => key === mode)?.[1];
  const caption = escapeHtml(label.trim() || "Book a meeting");
  const tag = mode === "click" ? "button" : "div";
  const layoutAttr = event.options ? "" : ' data-layout="' + layout + '"';
  const attrs =
    ' data-anveio-calendar="' +
    escapeHtml(url) +
    '" data-display="' +
    mode +
    '" data-label="' +
    caption +
    '" data-theme="' +
    theme +
    '" data-accent="' +
    accent +
    '"' +
    layoutAttr +
    (mode === "floating" ? ' data-side="' + side + '"' : "");
  const snippet =
    "<" +
    tag +
    (mode === "click" ? ' type="button"' : "") +
    attrs +
    ">" +
    (mode === "click" ? caption : "") +
    "</" +
    tag +
    '>\n<script defer src="' +
    escapeHtml(new URL(url).origin) +
    '/calendar/embed.js"></script>';
  const params = new URLSearchParams({ embed: "1", theme, accent, layout });
  return (
    <Modal title={title ?? "Embed"} wide close={close}>
      {mode ? (
        <div className="av-stack">
          <div className="av-actions">
            <button
              className="quiet"
              onClick={() => {
                setMode(undefined);
                setPreview(false);
              }}
            >
              <ArrowLeft />
              Embed options
            </button>
          </div>
          {mode === "email" ? (
            <EmailPicker {...props} />
          ) : (
            <>
              <div className="av-embed-config">
                <label>
                  {mode === "inline" ? "Frame title" : "Button label"}
                  <input value={label} maxLength={70} onChange={(e) => setLabel(e.target.value)} />
                </label>
                {mode === "floating" && (
                  <label>
                    Button position
                    <select value={side} onChange={(e) => setSide(e.target.value)}>
                      <option value="right">Bottom right</option>
                      <option value="left">Bottom left</option>
                    </select>
                  </label>
                )}
                <label>
                  Theme
                  <select value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)}>
                    <option value="system">System</option>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                  </select>
                </label>
                {!event.options && (
                  <label>
                    Initial layout
                    <select
                      value={layout}
                      onChange={(e) => setLayout(e.target.value as typeof layout)}
                    >
                      {layouts.map((v) => (
                        <option key={v} value={v}>
                          {{ month: "Month", week: "Weekly", column: "Column" }[v]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Accent color
                  <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
                </label>
              </div>
              {mode === "floating" && (
                <div
                  className="av-pad av-surface"
                  style={{
                    textAlign: side === "left" ? "left" : "right",
                    overflowWrap: "anywhere",
                  }}
                >
                  <span
                    style={{
                      background: accent,
                      color: contrast(accent),
                      padding: "10px 14px",
                      borderRadius: 24,
                      display: "inline-block",
                    }}
                  >
                    {label.trim() || "Book a meeting"}
                  </span>
                </div>
              )}
              {preview && (
                <div className="av-surface av-embed-preview" inert>
                  <iframe
                    title="Booking preview"
                    src={url + "?" + params}
                    referrerPolicy="no-referrer"
                  />
                </div>
              )}
              <label>
                Website code
                <textarea
                  className="av-embed-code"
                  readOnly
                  rows={5}
                  onFocus={(e) => e.target.select()}
                  value={snippet}
                />
              </label>
              <small>
                {local() ? "Local preview only. " : ""}Paste this into your HTML. Include the script
                just once per page.{event.options ? " This invite closes after one booking." : ""}
              </small>
              <div className="av-actions end av-embed-footer">
                <button onClick={() => setPreview((v) => !v)}>
                  {preview ? "Hide preview" : "Show preview"}
                </button>
                <CopyButton text={snippet} label="Copy code" />
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="av-stack">
          <p>Choose how to share {event.title}.</p>
          {choices.map(([key, name, description, Icon]) => (
            <button className="av-embed-choice" key={key} onClick={() => setMode(key)}>
              <Icon />
              <span>
                <strong>{name}</strong>
                <small>{description}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
