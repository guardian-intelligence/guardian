import { Fragment } from "react";
import { descriptionLink, type DescriptionDetails, type DescriptionBlocks } from "./description";
function consecutive<T>(items: T[], together: (a: T, b: T) => boolean) {
  const groups: T[][] = [];
  for (const item of items) {
    const group = groups.at(-1);
    if (group && together(group[0]!, item)) group.push(item);
    else groups.push([item]);
  }
  return groups;
}
function line(row: DescriptionBlocks[number], preview: boolean) {
  if (!row.runs.length) return <br />;
  return consecutive(row.runs, (a, b) => a.href === b.href).map((group, i) => {
    const href = group[0]?.href;
    const label = group.map(({ text, bold, italic }, index) => {
      const textNode = italic ? <em>{text}</em> : text;
      return bold ? (
        <strong key={index}>{textNode}</strong>
      ) : (
        <Fragment key={index}>{textNode}</Fragment>
      );
    });
    if (!href || !descriptionLink(href)) return <Fragment key={i}>{label}</Fragment>;
    return preview ? (
      <span key={i} className="av-text-link">
        {label}
      </span>
    ) : (
      <a
        key={i}
        target="_blank"
        rel="noopener noreferrer nofollow"
        title={new URL(href).hostname}
        href={href}
      >
        {label}
      </a>
    );
  });
}
// Only generate React text, emphasis, headings, safe links and flat lists.
// Do not accept raw HTML or run a general rich-text engine on the guest page.
export function MeetingDescription({
  value,
  preview = false,
}: {
  value: DescriptionDetails;
  preview?: boolean | undefined;
}) {
  const blocks = value.descriptionBlocks;
  if (!value.description) return null;
  if (!blocks?.length) return <p className="av-description">{value.description}</p>;
  const groups = consecutive(
    blocks,
    (a, b) => (a.kind === "bullet" || a.kind === "number") && a.kind === b.kind,
  );
  return (
    <div className="av-rich-description">
      {groups.map((group, i) => {
        const row = group[0]!;
        if (row.kind === "number" || row.kind === "bullet") {
          const List = row.kind === "number" ? "ol" : "ul";
          return (
            <List key={i}>
              {group.map((item, k) => (
                <li key={k}>{line(item, preview)}</li>
              ))}
            </List>
          );
        }
        const Block = row.kind === "paragraph" || preview ? "p" : "h2";
        return (
          <Block key={i} data-kind={row.kind}>
            {line(row, preview)}
          </Block>
        );
      })}
    </div>
  );
}
