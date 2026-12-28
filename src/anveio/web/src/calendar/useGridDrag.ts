import { useEffect, useRef, useState, type RefObject, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Gesture<T> = {
  id: number;
  origin: Point;
  source: T;
  button: HTMLElement;
  dragging: boolean;
  frame?: number;
};
type Bounds = { left: number; right: number; top: number; bottom: number };

// Hit-test the visible, scrollable area only. Rulers and headers are sticky.
function content(box: HTMLElement): Bounds {
  const rect = box.getBoundingClientRect();
  const corner = box.querySelector("[data-grid-corner]")?.getBoundingClientRect();
  return {
    left: corner?.right ?? rect.left,
    top: corner?.bottom ?? rect.top,
    right: rect.left + box.clientLeft + box.clientWidth,
    bottom: rect.top + box.clientTop + box.clientHeight,
  };
}
export function gridPoint(box: HTMLElement, point: Point, rows: number) {
  const bounds = content(box);
  if (
    point.y < bounds.top ||
    point.y >= bounds.bottom ||
    point.x < bounds.left ||
    point.x >= bounds.right
  )
    return;
  const columns = box.querySelectorAll<HTMLElement>("[data-grid-day]");
  for (let i = 0; i < columns.length; i++) {
    const rect = columns[i]!.getBoundingClientRect();
    if (
      point.x >= rect.left &&
      point.x < rect.right &&
      point.y >= rect.top &&
      point.y < rect.bottom
    )
      return { index: i, row: ((point.y - rect.top) * rows) / rect.height };
  }
  return undefined;
}
function autoScroll(box: HTMLElement, p: Point) {
  const { left, right, top, bottom } = content(box);
  if (p.x < left || p.x >= right || p.y < top || p.y >= bottom) return false;
  function step(a: number, b: number) {
    const edge = Math.min(a, b);
    return edge >= 26 ? 0 : (a < b ? -1 : 1) * Math.ceil((26 - edge) / 3);
  }
  const before = box.scrollTop,
    side = box.scrollLeft;
  box.scrollBy(step(p.x - left, right - p.x), step(p.y - top, bottom - p.y));
  return before !== box.scrollTop || side !== box.scrollLeft;
}
function release<T>(g: Gesture<T>) {
  if (g.frame !== undefined) cancelAnimationFrame(g.frame);
  if (g.button.hasPointerCapture(g.id)) g.button.releasePointerCapture(g.id);
}

// A press still opens details. Only a deliberate drag stages an edit. Touch
// callers supply an explicit handle so the rest of the grid stays scrollable.
export function useGridDrag<T, U>(
  box: RefObject<HTMLElement | null>,
  locate: (source: T, box: HTMLElement, p: Point) => U,
  drop: (source: T, result: U) => void,
) {
  const current = useRef<Gesture<T> | undefined>(undefined);
  const suppress = useRef(false);
  const [preview, show] = useState<{ source: T; result: U }>();
  useEffect(() => {
    function cancel() {
      const g = current.current;
      current.current = undefined;
      if (g) {
        release(g);
        show(undefined);
      }
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && current.current) {
        e.preventDefault();
        cancel();
      }
    }
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape);
      if (current.current) release(current.current);
      current.current = undefined;
    };
  }, []);
  function start(e: PointerEvent<HTMLElement>, source: T) {
    if (e.button !== 0 || !e.isPrimary || current.current) return;
    const button = e.currentTarget;
    button.setPointerCapture(e.pointerId);
    current.current = {
      source,
      id: e.pointerId,
      origin: { x: e.clientX, y: e.clientY },
      button,
      dragging: false,
    };
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = current.current;
    if (!g || g.id !== e.pointerId) return;
    const point = { x: e.clientX, y: e.clientY };
    if (!g.dragging && Math.hypot(point.x - g.origin.x, point.y - g.origin.y) < 5) return;
    e.preventDefault();
    g.dragging = suppress.current = true;
    if (g.frame !== undefined) cancelAnimationFrame(g.frame);
    const tick = () => {
      if (!box.current || current.current !== g) return;
      const scrolled = autoScroll(box.current, point);
      show({ source: g.source, result: locate(g.source, box.current, point) });
      if (scrolled) g.frame = requestAnimationFrame(tick);
    };
    tick();
  }
  function end(e: PointerEvent<HTMLElement>) {
    const g = current.current;
    if (!g || g.id !== e.pointerId) return;
    current.current = undefined;
    release(g);
    show(undefined);
    if (g.dragging && e.type === "pointerup" && box.current)
      drop(g.source, locate(g.source, box.current, { x: e.clientX, y: e.clientY }));
  }
  return {
    start,
    preview,
    handlers: {
      onPointerDownCapture: () => {
        if (!current.current) suppress.current = false;
      },
      onClickCapture: (e: import("react").MouseEvent<HTMLElement>) => {
        if (suppress.current && e.detail > 0) {
          e.preventDefault();
          e.stopPropagation();
          suppress.current = false;
        }
      },
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}
