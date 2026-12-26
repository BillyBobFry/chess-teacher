/** What becomes of a new game that didn't start, when the player may have left the page it was started from. */

/**
 * `show` it on its own page, for as long as the player stays there; `forget` it once they leave
 * having seen it, so it isn't there on coming back; `tell` them where they are now when it failed
 * after they left, as nothing else would (UX-14).
 */
export function failedStart({
  failed,
  onItsPage,
  shown,
}: {
  failed: boolean;
  /** The player is on the page they started it from. */
  onItsPage: boolean;
  /** They have seen this failure there. */
  shown: boolean;
}): "none" | "show" | "forget" | "tell" {
  if (!failed) return "none";
  if (onItsPage) return "show";
  return shown ? "forget" : "tell";
}
