import { ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { Zoom, ZoomSteps } from "../lib/chart-zoom.ts";
import { m } from "../paraglide/messages.js";
import { IconButton } from "./IconButton.tsx";
import { SkeletonBlock } from "./Skeleton.tsx";

/**
 * How many games a chart shows, between the buttons that show fewer and more of them (UX-133).
 * It goes beside the chart, never inside what hides it when there is too little to draw, so the
 * player can always zoom back out.
 */
export function ChartZoom({
  games,
  steps,
  onZoom,
}: {
  /** Games loaded, which may be fewer than the zoom asks for. */
  games: number;
  steps: ZoomSteps;
  onZoom: (zoom: Zoom) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  // A button that can go no further is disabled, and a disabled button drops focus to the page:
  // move it to the other one, whether the press disabled it or the games that came after it. By
  // then the browser may have dropped it already, so the button that had it is remembered.
  const focused = useRef<Zoom | null>(null);
  useLayoutEffect(() => {
    const from = focused.current;
    if (from === null || steps[from] !== null) return;
    const other = from === "in" ? "out" : "in";
    if (steps[other] !== null) group.current?.querySelector<HTMLElement>(`[data-zoom="${other}"]`)?.focus();
  }, [steps]);

  const button = (zoom: Zoom, icon: LucideIcon, label: string) => (
    <IconButton
      data-zoom={zoom}
      icon={icon}
      label={label}
      isDisabled={steps[zoom] === null}
      onPress={() => onZoom(zoom)}
      onFocus={() => {
        focused.current = zoom;
      }}
      onBlur={(e) => {
        // Left for something else, not dropped by being disabled.
        if (!e.target.matches(":disabled")) focused.current = null;
      }}
    />
  );

  return (
    <div ref={group} role="group" aria-label={m.chart_zoom()} className="flex items-center gap-2">
      {button("in", ZoomIn, m.chart_zoom_in())}
      {/* A fixed width, so the buttons hold still as the number changes (UX-52). */}
      <span aria-live="polite" className="min-w-20 text-center text-sm text-fg-muted tabular-nums">
        {m.chart_zoom_games({ count: games })}
      </span>
      {button("out", ZoomOut, m.chart_zoom_out())}
    </div>
  );
}

/** The zoom on its way (UX-27), at its size. */
export function ChartZoomSkeleton() {
  return <SkeletonBlock className="h-11 w-46 rounded-control" />;
}
