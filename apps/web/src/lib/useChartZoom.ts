import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { pinchStep, wheelStep, type Zoom } from "./chart-zoom.ts";

/** Between two steps, so one gesture doesn't run through every zoom before the player sees one. */
const STEP_MS = 250;
/** A pause this long ends a ctrl+wheel gesture: what it hadn't added up to is forgotten. */
const WHEEL_PAUSE_MS = 400;

/** A wheel's move in pixels: some count in lines, or in pages. */
const pixels = (e: WheelEvent) =>
  e.deltaY *
  (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 400 : 1);

/**
 * Zooms a chart by pinching it, or with ctrl+wheel, which is also what browsers send for a pinch
 * on a trackpad (Safari alone doesn't). Only ever a shortcut for buttons (UX-23). `area` goes on
 * the element round the plot. The plot is a slider that picks a game as a finger lands on it and
 * moves, so it calls the `select` returned here: the second finger of a pinch puts back what the
 * first one picked, and nothing is picked until every finger is up.
 */
export function useChartZoom({
  selected,
  onSelect,
  onZoom,
}: {
  selected: number;
  onSelect: (index: number) => void;
  onZoom: (zoom: Zoom) => void;
}): { area: RefObject<HTMLDivElement | null>; select: (index: number) => void } {
  const area = useRef<HTMLDivElement>(null);
  const pinching = useRef(false);
  const step = useEffectEvent(onZoom);
  const picked = useEffectEvent(() => selected);
  const restore = useEffectEvent(onSelect);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    let steppedAt = -Infinity;

    let total = 0;
    let wheeledAt = -Infinity;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      // Or the browser zooms the whole page, which is why the listener can't be passive.
      e.preventDefault();
      if (e.timeStamp - wheeledAt > WHEEL_PAUSE_MS) total = 0;
      wheeledAt = e.timeStamp;
      if (e.timeStamp - steppedAt < STEP_MS) return;
      const moved = wheelStep(total, pixels(e));
      total = moved.total;
      if (!moved.zoom) return;
      steppedAt = e.timeStamp;
      step(moved.zoom);
    };

    const fingers = new Map<number, { x: number; y: number }>();
    let before = 0;
    let from = 0;
    const apart = () => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      if (fingers.size === 0) before = picked();
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size < 2) return;
      if (!pinching.current) restore(before);
      pinching.current = true;
      from = apart();
    };
    const onMove = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size < 2 || e.timeStamp - steppedAt < STEP_MS) return;
      const moved = pinchStep(from, apart());
      if (!moved) return;
      from = moved.from;
      steppedAt = e.timeStamp;
      step(moved.zoom);
    };
    const onUp = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      from = apart();
      if (fingers.size === 0) pinching.current = false;
    };

    const stop = new AbortController();
    const { signal } = stop;
    el.addEventListener("wheel", onWheel, { passive: false, signal });
    // Captured, so what was picked is noted before the slider hears of the finger and picks.
    el.addEventListener("pointerdown", onDown, { capture: true, signal });
    // On the window: zooming can remove the very mark a finger landed on, and its events with it.
    window.addEventListener("pointermove", onMove, { signal });
    window.addEventListener("pointerup", onUp, { signal });
    window.addEventListener("pointercancel", onUp, { signal });
    return () => {
      stop.abort();
      pinching.current = false;
    };
  }, []);

  return {
    area,
    select: (index) => {
      if (!pinching.current) onSelect(index);
    },
  };
}
