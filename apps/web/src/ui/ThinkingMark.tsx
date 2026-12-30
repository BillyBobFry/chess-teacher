import { Sparkle } from "lucide-react";

/**
 * A small sparkle beside a line of text that says what the app is busy with (UX-11): it turns
 * slowly and breathes for as long as it's shown. The text is the status; this is decoration, so
 * it is hidden from screen readers. As tall as the text and never squeezed, so it adds no height to
 * the line (UX-27).
 *
 * Under reduced motion it only fades, slowly, so it still reads as busy (UX-26).
 */
export function ThinkingMark() {
  return (
    <Sparkle
      aria-hidden
      className="size-[1em] shrink-0 animate-thinking fill-current motion-reduce:animate-[pulse_4s_ease-in-out_infinite]"
    />
  );
}
