/** A scrolling box's scroll, as the DOM gives it: `scrollHeight`, `scrollTop`, `clientHeight`. */
export interface Scroll {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

/**
 * The height to keep for a box in a scrolling view whose content is now `content` high, when the
 * box is `held` high: only as much as stops its scroller's position being clamped, which would
 * pull everything above it down (UX-27). Shrinking by no more than the room left to scroll below
 * the view moves nothing in it, so the box keeps `held` only at the very end of the scroll, and
 * none of it with the scroll a box's height from its end. `scroll` is null when nothing scrolls.
 */
export function heldHeight(content: number, held: number, scroll: Scroll | null): number {
  if (!scroll) return content;
  // Rounded down, so a fraction of a pixel's scroll is never taken as room to shrink into.
  const below = Math.floor(Math.max(0, scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight));
  return Math.max(content, held - below);
}
