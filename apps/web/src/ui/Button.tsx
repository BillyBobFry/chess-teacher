import { LoaderCircle } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components";
import { tv, type VariantProps } from "tailwind-variants";

/** Shared with the other pressable primitives (ToggleButton, Disclosure), so they behave alike. */
export const pressable = [
  "cursor-pointer [font:inherit]",
  // UX-25: named properties, settled, and none under reduced motion (UX-26).
  "transition-[background-color,border-color,color] duration-150 ease-settle motion-reduce:transition-none",
  // UX-22: a ring for keyboard focus only.
  "outline-none data-focus-visible:outline-2 data-focus-visible:outline-offset-2 data-focus-visible:outline-solid data-focus-visible:outline-primary",
  "data-disabled:cursor-default data-disabled:opacity-50",
];

/** A secondary button's look, for primitives that sit beside buttons. */
export const secondaryLook = [
  "min-h-11 min-w-11 rounded-control border border-border bg-surface text-fg",
  "data-hovered:border-fg-muted data-pressed:border-fg-muted data-pressed:bg-surface-muted",
  // UX-45: a popover's or menu's trigger holds its hover look while what it opened is open.
  "aria-expanded:border-fg-muted",
];

/**
 * Text inside a sentence that opens something (a move's preview): the text's own colour, with a
 * dotted underline so it reads as pressable (UX-61). Shared with `InlineButton`, and the
 * `inline` variant (a move in the move list) adds its target to it.
 */
export const inlineLook = [
  "-mx-0.5 rounded-inline border-0 bg-transparent px-0.5 text-inherit",
  "underline decoration-fg-muted decoration-dotted underline-offset-[0.2em]",
  "data-hovered:bg-fg/10 data-pressed:bg-fg/15 aria-expanded:bg-fg/10",
];

/** Shared with `Link`, which can look like a button. */
export const button = tv({
  base: ["inline-flex items-center justify-center gap-2 text-center", ...pressable],
  variants: {
    // UX-46: every hover has a pressed state. React Aria reports no hover from touch (UX-23).
    variant: {
      /** The view's one main action (UX-12). */
      primary: [
        "border-primary bg-primary font-semibold text-on-primary",
        "data-hovered:border-primary-hover data-hovered:bg-primary-hover",
        "data-pressed:border-primary-pressed data-pressed:bg-primary-pressed",
        // UX-45: a menu's trigger holds its hover look while the menu is open.
        "aria-expanded:border-primary-hover aria-expanded:bg-primary-hover",
      ],
      secondary: secondaryLook,
      /** An action that can't be undone, confirmed first (UX-15). */
      critical: [
        "border-critical bg-critical font-semibold text-on-critical",
        "data-hovered:border-critical-hover data-hovered:bg-critical-hover",
        "data-pressed:border-critical-pressed data-pressed:bg-critical-pressed",
      ],
      /**
       * An icon on a row that is itself pressable (a row's "…"): no box of its own, so the row
       * reads as one surface, and on hover a step on from the row's own hover (UX-8).
       */
      quiet: [
        "rounded-control border-0 bg-transparent text-fg",
        "data-hovered:bg-fg/10 data-pressed:bg-fg/15",
        // UX-45: a menu's trigger holds its hover look while the menu is open.
        "aria-expanded:bg-fg/10",
      ],
      /** Looks like a link, underlined so it's never colour alone (UX-61). */
      link: [
        "border-0 bg-transparent p-0 text-primary underline underline-offset-2",
        "data-hovered:decoration-2 data-pressed:text-primary-pressed",
      ],
      /**
       * A move in a list of moves, which looks like text but is a control there, so it takes a
       * 44px target on a coarse pointer (UX-23). Text inside a sentence is an `InlineButton`.
       */
      inline: [...inlineLook, "pointer-coarse:min-h-11 pointer-coarse:min-w-11"],
      /**
       * An item in a list that shows something when pressed, like a move that puts the board
       * there. `aria-current` marks the one being shown.
       */
      item: [
        "rounded-inline border-0 bg-transparent px-1 text-start text-inherit",
        "data-hovered:bg-fg/10 data-pressed:bg-fg/15",
        "aria-[current=true]:bg-primary aria-[current=true]:font-semibold aria-[current=true]:text-on-primary",
        "aria-[current=true]:data-hovered:bg-primary-hover aria-[current=true]:data-pressed:bg-primary-pressed",
      ],
    },
    size: { medium: "", large: "" },
    /**
     * `circle` is for a single glyph or initial, like the account menu's. `square` is for a
     * single icon: use `IconButton`, which sets it and names the button.
     */
    shape: { rectangle: "", circle: "rounded-full", square: "" },
  },
  compoundVariants: [
    // UX-23: 44px targets. A link is text; its target is the line it sits on.
    { variant: ["primary", "critical"], class: "min-h-11 min-w-11 rounded-control border" },
    {
      variant: ["primary", "secondary", "critical"],
      shape: "rectangle",
      size: "medium",
      class: "px-3.5 py-2",
    },
    {
      variant: ["primary", "secondary", "critical"],
      shape: "rectangle",
      size: "large",
      class: "px-6 py-3 text-lg",
    },
    { shape: "circle", class: "size-11 rounded-full p-0" },
    { shape: "square", class: "size-11 p-0" },
  ],
  defaultVariants: { variant: "secondary", size: "medium", shape: "rectangle" },
});

type ButtonProps = Omit<AriaButtonProps, "className"> &
  VariantProps<typeof button> & {
    /** Placement only (margin, width, grid or flex placement); looks come from `variant`. */
    className?: string;
    /** The keyboard shortcuts that also do this, for screen readers ("Control+Z Meta+Z"). */
    "aria-keyshortcuts"?: string;
    /** Marks the item being shown, in a list of them (the `item` variant). */
    "aria-current"?: "true";
    /**
     * A count on the button's corner, such as how many filters a list has on. `text` is the
     * count as shown, formatted for the locale; `label` is what screen readers hear after the
     * button's name ("(2 on)").
     */
    badge?: { text: string; label: string };
  };

const setAttribute = (el: HTMLElement | null, name: string, value: string | undefined) => {
  if (value) el?.setAttribute(name, value);
  else el?.removeAttribute(name);
};

/**
 * Every button in the app (UX-37). Props are React Aria's: `onPress`, `isDisabled`, `type`. With
 * `isPending` it can't be pressed and a spinner covers its label, which keeps the button's width
 * and its name (UX-12).
 */
export function Button({
  variant,
  size,
  shape,
  className,
  "aria-keyshortcuts": keyShortcuts,
  "aria-current": current,
  badge,
  children,
  isPending,
  ...props
}: ButtonProps) {
  // React Aria doesn't pass these through to the element, so set them here.
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    setAttribute(ref.current, "aria-keyshortcuts", keyShortcuts);
    setAttribute(ref.current, "aria-current", current);
    setAttribute(ref.current, "aria-busy", isPending ? "true" : undefined);
  }, [keyShortcuts, current, isPending]);

  return (
    <AriaButton
      // A submit button keeps focus where it is when pressed. Otherwise the field being left
      // shows its error on blur, the button moves before the press ends, and the press is lost.
      // Submitting then shows every error and focuses the first invalid field (UX-20).
      {...props}
      isPending={isPending}
      preventFocusOnPress={props.type === "submit" || props.preventFocusOnPress}
      ref={ref}
      className={button({
        variant,
        size,
        shape,
        className: [(badge || isPending) && "relative", isPending && "cursor-default", className],
      })}
    >
      {(values) => (
        <>
          {isPending ? (
            <>
              {/* Seen through, not hidden: a hidden label would leave the button without a name. */}
              <span className="inline-flex items-center justify-center gap-2 opacity-0">
                {typeof children === "function" ? children(values) : children}
              </span>
              <span aria-hidden className="absolute inset-0 flex items-center justify-center">
                {/* Under reduced motion it slows rather than stops, so it still reads as busy (UX-26). */}
                <LoaderCircle className="size-5 animate-spin motion-reduce:[animation-duration:6s]" />
              </span>
            </>
          ) : typeof children === "function" ? (
            children(values)
          ) : (
            children
          )}
          {badge && (
            <>
              {/* On the corner, so the button keeps its size as the count comes and goes. */}
              <span
                aria-hidden
                className="absolute -end-2 -top-2 min-w-5 rounded-full bg-primary px-1.5 text-xs leading-5 font-semibold text-on-primary tabular-nums"
              >
                {badge.text}
              </span>
              <span className="sr-only"> {badge.label}</span>
            </>
          )}
        </>
      )}
    </AriaButton>
  );
}
