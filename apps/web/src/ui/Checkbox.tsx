import { Check } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Checkbox as AriaCheckbox } from "react-aria-components";

/**
 * An on or off choice that takes effect when the form it's in is used. `description` sits under
 * the label, lined up with its text, and is read out with the checkbox.
 */
export function Checkbox({
  isSelected,
  isDisabled,
  onChange,
  children,
  description,
  className,
}: {
  isSelected: boolean;
  /** Can't be changed right now, e.g. while what was chosen is in use. */
  isDisabled?: boolean;
  onChange: (isSelected: boolean) => void;
  children: ReactNode;
  /** What the choice does, under the label. */
  description?: string;
  /** Placement only. */
  className?: string;
}) {
  const descriptionId = useId();
  const box = (
    <AriaCheckbox
      isSelected={isSelected}
      isDisabled={isDisabled}
      onChange={onChange}
      aria-describedby={description === undefined ? undefined : descriptionId}
      className={[
        "group flex min-h-11 cursor-pointer items-center gap-2.5 outline-none data-disabled:cursor-default data-disabled:opacity-50",
        description === undefined && className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span
        aria-hidden
        className={[
          "flex size-5 shrink-0 items-center justify-center rounded-inline border-2 border-fg-muted bg-surface",
          "transition-[background-color,border-color] duration-150 ease-settle motion-reduce:transition-none",
          "group-data-hovered:border-fg group-data-pressed:bg-surface-muted",
          "group-data-selected:border-primary group-data-selected:bg-primary",
          "group-data-selected:group-data-pressed:bg-primary-pressed",
          "group-data-focus-visible:outline-2 group-data-focus-visible:outline-offset-2 group-data-focus-visible:outline-solid group-data-focus-visible:outline-primary",
        ].join(" ")}
      >
        {/* 3.75 on Lucide's 24-unit grid is the 2.2px line the tick has always had at this size. */}
        <Check
          aria-hidden
          strokeWidth={3.75}
          className="hidden size-3.5 text-on-primary group-data-selected:block"
        />
      </span>
      {children}
    </AriaCheckbox>
  );
  if (description === undefined) return box;
  // Outside the label, so it isn't part of the checkbox's name. Indented by the box and the gap.
  return (
    <div className={className}>
      {box}
      <p id={descriptionId} className="m-0 max-w-[65ch] ps-7.5 text-fg-muted">
        {description}
      </p>
    </div>
  );
}
