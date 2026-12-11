import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "./Button.tsx";
import { Kbd } from "./Kbd.tsx";
import { Tooltip } from "./Tooltip.tsx";

type IconButtonProps = Omit<
  ComponentProps<typeof Button>,
  "variant" | "size" | "shape" | "children" | "aria-label" | "aria-labelledby"
> & {
  /** A Lucide icon with one plausible reading, like undo or next (UX-24). */
  icon: LucideIcon;
  /** The accessible name, and the tooltip unless `tooltip` is false: what it does, specific on a repeated row (UX-24). */
  label: string;
  /** `quiet` for an icon on a row that is itself pressable, such as a row's "…". */
  variant?: "secondary" | "quiet";
} & (
    | {
        /** The keyboard shortcut as the player sees it ("⌘Z"), shown in the tooltip after the label. */
        shortcut?: string;
        tooltip?: true;
      }
    | {
        shortcut?: never;
        /**
         * False for a convention glyph a tooltip would only repeat, such as a row's "…", where
         * one would pop up over the next row as the pointer passes down the list (UX-24).
         */
        tooltip: false;
      }
  );

/**
 * A button that shows only an icon. The label is its accessible name and, unless `tooltip` is
 * false, appears as a tooltip on hover or keyboard focus, so the icon must make sense without it
 * (UX-24).
 */
export function IconButton({ icon: Icon, label, shortcut, tooltip = true, ...props }: IconButtonProps) {
  const button = (
    <Button {...props} shape="square" aria-label={label}>
      <Icon aria-hidden className="size-5 shrink-0" />
    </Button>
  );
  if (!tooltip) return button;
  return (
    <Tooltip
      content={
        <>
          {label}
          {shortcut && <Kbd aria-hidden>{shortcut}</Kbd>}
        </>
      }
    >
      {button}
    </Tooltip>
  );
}
