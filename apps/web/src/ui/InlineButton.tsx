import { useRef, type ReactNode } from "react";
import { mergeProps, useButton, useFocusRing, useHover } from "react-aria";
import { tv } from "tailwind-variants";
import { inlineLook, pressable } from "./Button.tsx";

// Each line it wraps onto gets its own padding, corners and hover background.
const inlineButton = tv({
  base: [...pressable, "box-decoration-clone"],
  variants: {
    look: {
      /** A move or a line of moves, as notation: underlined, like a link (UX-61). */
      move: inlineLook,
      /**
       * Words bound to the board, which carry their own cue (an icon after them): the text as it
       * is. Its states change only the background, so the words never move or rewrap. The hover
       * tint is only where the device can hover: an extra, never the cue (UX-23).
       */
      words: [
        "rounded-inline text-inherit",
        "[@media(hover:hover)]:data-hovered:bg-fg/10 data-pressed:bg-fg/15 aria-expanded:bg-fg/10",
      ],
    },
  },
});

/**
 * Text inside a sentence that opens something and may wrap, like a line of moves: the trigger
 * of a `PopoverTrigger`, which supplies its press. A `<button>` is one box in any display, so a
 * long one drops to a line of its own and leaves the text around it alone; this is an inline
 * span that React Aria makes a button (role, tab stop, Enter and Space, press, hover, focus
 * ring). Like a text link, its target is the line it sits on (UX-23). It takes no `onPress`:
 * used outside a trigger it is a tab stop that does nothing.
 */
export function InlineButton({ look, children }: { look: "move" | "words"; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { buttonProps, isPressed } = useButton({ elementType: "span" }, ref);
  const { hoverProps, isHovered } = useHover({});
  const { focusProps, isFocusVisible } = useFocusRing();
  return (
    <span
      {...mergeProps(buttonProps, hoverProps, focusProps)}
      ref={ref}
      // The data attributes `Button`'s styles read, so both look and respond alike.
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      className={inlineButton({ look })}
    >
      {children}
    </span>
  );
}
