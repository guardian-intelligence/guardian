import {
  cloneElement,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
export type TimeButton = ReactElement<ButtonHTMLAttributes<HTMLButtonElement>>;

// Mirror the responsive columns in the accessibility tree. The browser
// owns the breakpoint. Slot identity survives a background update.
export function TimeGrid({
  label,
  children,
  dense = false,
  busy = false,
  fallback,
}: {
  label: string;
  children: TimeButton[];
  dense?: boolean;
  busy?: boolean;
  fallback?: ReactNode;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  const [cursor, setCursor] = useState<ReactElement["key"]>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    const element = grid.current!;
    const sync = () => {
      const style = getComputedStyle(element);
      const n = style.display === "grid" ? style.gridTemplateColumns.split(" ").length : 1;
      if (n !== columns) {
        restore.current = element.contains(document.activeElement);
        setColumns(n);
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    return () => observer.disconnect();
  }, [columns]);
  useLayoutEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    grid.current?.querySelector<HTMLButtonElement>("button[tabindex='0']")?.focus();
  }, [columns]);
  const open = children.filter((x) => !x.props.disabled);
  const entry =
    open.find((x) => x.key === cursor) ?? open.find((x) => x.props["aria-pressed"]) ?? open[0];
  function move(e: KeyboardEvent<HTMLDivElement>) {
    if (
      e.altKey ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      !(e.target instanceof HTMLButtonElement)
    )
      return;
    const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
    const at = buttons.indexOf(e.target);
    if (at < 0) return;
    let delta: number;
    let i: number;
    switch (e.key) {
      case "Home":
        delta = 1;
        i = 0;
        break;
      case "End":
        delta = -1;
        i = buttons.length - 1;
        break;
      case "ArrowUp":
        delta = -columns;
        i = at + delta;
        break;
      case "ArrowDown":
        delta = columns;
        i = at + delta;
        break;
      case "ArrowLeft":
        delta = -1;
        i = at + delta;
        break;
      case "ArrowRight":
        delta = 1;
        i = at + delta;
        break;
      case "PageUp":
      case "PageDown": {
        const rows = Math.max(
          1,
          Math.floor(
            e.currentTarget.clientHeight /
              (e.target.offsetHeight + parseFloat(getComputedStyle(e.currentTarget).rowGap || "0")),
          ),
        );
        delta = e.key === "PageUp" ? -1 : 1;
        i = Math.max(0, Math.min(buttons.length - 1, at + rows * columns * delta));
        break;
      }
      default:
        return;
    }
    e.preventDefault();
    for (; buttons[i]; i += delta)
      if (!buttons[i]!.disabled) {
        buttons[i]!.focus();
        break;
      }
  }
  return (
    <div
      ref={grid}
      // Firefox gives scrolling containers their own tab stop. When
      // every time is unavailable, keep the container scrollable by key.
      tabIndex={entry || !children.length ? -1 : 0}
      className={"av-scroll" + (dense ? " av-dense" : "")}
      role={children.length ? "grid" : undefined}
      aria-label={children.length ? label : undefined}
      aria-busy={busy}
      onKeyDown={move}
    >
      {children.length
        ? Array.from({ length: Math.ceil(children.length / columns) }, (_, row) => (
            <div role="row" key={row}>
              {children.slice(row * columns, (row + 1) * columns).map((b) => (
                <div role="gridcell" key={b.key}>
                  {cloneElement(b, {
                    tabIndex: entry === b ? 0 : -1,
                    onFocus: (e) => {
                      setCursor(b.key);
                      b.props.onFocus?.(e);
                    },
                  })}
                </div>
              ))}
            </div>
          ))
        : fallback}
    </div>
  );
}
