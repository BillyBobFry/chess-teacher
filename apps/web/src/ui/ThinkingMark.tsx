import { Sparkle } from "lucide-react";

/** Each star is drawn in the text's colour. Under reduced motion they only fade, together and slowly. */
const STAR = "absolute overflow-visible fill-current motion-reduce:animate-[pulse_4s_ease-in-out_infinite]";

/**
 * The mark after a line of text that says what the app is busy with (UX-11): a sparkle that rocks
 * and breathes, and two smaller ones that twinkle beside it, each in its own time. The text is the
 * status; this is decoration, so it is hidden from screen readers.
 *
 * Its space is kept while it isn't `shown`, so nothing moves when it fades in, and it is as tall as
 * the text and never squeezed, so it adds no height to the line (UX-27).
 */
export function ThinkingMark({ shown }: { shown: boolean }) {
  return (
    <span aria-hidden className="relative h-[1em] w-[1.25em] shrink-0">
      {shown && (
        <span className="absolute inset-0 animate-thinking-in">
          <Sparkle className={`${STAR} bottom-0 left-0 size-[0.85em] animate-thinking`} />
          <Sparkle className={`${STAR} top-0 right-0 size-[0.5em] animate-twinkle`} />
          <Sparkle className={`${STAR} right-[0.05em] bottom-0 size-[0.4em] animate-twinkle-late`} />
        </span>
      )}
    </span>
  );
}
