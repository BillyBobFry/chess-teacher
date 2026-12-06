import { useRef, type ReactNode } from "react";
import { mergeProps, useButton, useFocusRing, useHover } from "react-aria";
import { tv } from "tailwind-variants";
import { inlineLook, pressable } from "./Button.tsx";

// Each line it wraps onto gets its own padding, corners and hover background.
const inlineButton = tv({ base: [...pressable, ...inlineLook, "box-decoration-clone"] });

/**
 * Text inside a sentence that opens something and may wrap, like a line of moves: the trigger
 * of a `PopoverTrigger`, which supplies its press. A `<button>` is one box in any display, so a
 * long one drops to a line of its own and leaves the text around it alone; this is an inline
 * span that React Aria makes a button (role, tab stop, Enter and Space, press, hover, focus
 * ring). Like a text link, its target is the line it sits on (UX-23). It takes no `onPress`:
 * used outside a trigger it is a tab stop that does nothing.
 */
export function InlineButton({ children }: { children: ReactNode }) {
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
      className={inlineButton()}
    >
      {children}
    </span>
  );
}
