import { useId, type ReactNode } from "react";
import { Switch as AriaSwitch } from "react-aria-components";

/**
 * An on or off choice that applies at once (UX-56), read out as a switch. Its label says what
 * happens when it is on, never a negative. `description` sits under the label, lined up with its
 * text, and is read out with the switch; `aside` (a count, say) sits at the label's end, outside
 * its name.
 */
export function Switch({
  isSelected,
  onChange,
  children,
  description,
  aside,
  className,
}: {
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  children: ReactNode;
  /** What the choice does, under the label. */
  description: string;
  /** Data about the choice at the end of its label's line, or null. */
  aside: ReactNode;
  /** Placement only. */
  className?: string;
}) {
  const descriptionId = useId();
  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <AriaSwitch
          isSelected={isSelected}
          onChange={onChange}
          aria-describedby={descriptionId}
          className="group flex min-h-11 cursor-pointer items-center gap-3 outline-none"
        >
          <span
            aria-hidden
            className={[
              "flex h-6 w-10 shrink-0 items-center rounded-full border-2 border-fg-muted bg-surface p-0.5",
              "transition-[background-color,border-color] duration-150 ease-settle motion-reduce:transition-none",
              "group-data-hovered:border-fg group-data-pressed:bg-surface-muted",
              "group-data-selected:border-primary group-data-selected:bg-primary",
              "group-data-selected:group-data-pressed:bg-primary-pressed",
              "group-data-focus-visible:outline-2 group-data-focus-visible:outline-offset-2 group-data-focus-visible:outline-solid group-data-focus-visible:outline-primary",
            ].join(" ")}
          >
            {/* The knob's side says on or off, not the colour alone (UX-36). */}
            <span
              className={[
                "size-4 rounded-full bg-fg-muted",
                "transition-transform duration-150 ease-settle motion-reduce:transition-none",
                "group-data-selected:translate-x-4 group-data-selected:bg-on-primary",
                "rtl:group-data-selected:-translate-x-4",
              ].join(" ")}
            />
          </span>
          {children}
        </AriaSwitch>
        {/* Indented as the description is, for when a long label pushes it onto a line of its own. */}
        {aside && <div className="ms-13">{aside}</div>}
      </div>
      {/* Outside the switch, so it isn't part of its name. Indented by the track and the gap. */}
      <p id={descriptionId} className="m-0 max-w-[65ch] ps-13 text-fg-muted">
        {description}
      </p>
    </div>
  );
}
