import type { ReactNode } from "react";

/**
 * Content on its way (UX-11): bars in the shape of what will come (UX-27), and `label` read out
 * once in its place. The bars themselves are hidden from screen readers. Neither box adds space
 * of its own, so the bars' margins meet the page's as the real content's would.
 */
export function Skeleton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

/**
 * Under reduced motion the pulse slows rather than stops, so it still reads as loading (UX-26).
 * The transparent border draws the shape in forced colours, where backgrounds are dropped.
 */
const PULSE =
  "animate-pulse border border-transparent bg-fg/10 motion-reduce:animate-[pulse_4s_ease-in-out_infinite]";

/** A bar for text to come. `className` sets its width and height (placement only). */
export function SkeletonLine({ className }: { className: string }) {
  return <div className={`${PULSE} rounded-inline ${className}`} />;
}

/**
 * One line of text to come, exactly as tall as the line it stands for: give it the real text's
 * size and leading (`text-sm`, `text-xl leading-snug`), margins and a width. Its bar sits inside
 * the line box, so lines one under another stay apart.
 */
export function SkeletonText({ className }: { className: string }) {
  return (
    <div className={`h-lh py-1 ${className}`}>
      <div className={`${PULSE} h-full rounded-inline`} />
    </div>
  );
}

/** Something to come that isn't text, such as a board or a button. `className` sets its size. */
export function SkeletonBlock({ className }: { className: string }) {
  return <div className={`${PULSE} ${className}`} />;
}
