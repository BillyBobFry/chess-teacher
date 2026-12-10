import { FieldError, Label, Radio, RadioGroup as AriaRadioGroup, Text } from "react-aria-components";
import { tv } from "tailwind-variants";
import type { ReactNode } from "react";

const focusRing =
  "outline-none data-focus-visible:relative data-focus-visible:z-10 data-focus-visible:outline-2 data-focus-visible:outline-offset-2 data-focus-visible:outline-solid data-focus-visible:outline-primary";

const styles = tv({
  slots: {
    options: "",
    option: [
      "group cursor-pointer bg-surface text-fg",
      "data-disabled:cursor-default data-disabled:text-fg-muted",
      focusRing,
    ],
  },
  variants: {
    // UX-36: a ruled-out option is struck through as well as muted; a disabled group is not.
    ruledOut: { true: { option: "line-through" } },
    variant: {
      // UX-56: 2 to 4 short options.
      segmented: {
        options: "inline-flex flex-wrap",
        option: [
          "flex min-h-11 items-center border border-border px-4 py-2",
          "-ms-px first:ms-0 first:rounded-s-control last:rounded-e-control",
          "data-hovered:bg-surface-muted data-pressed:bg-border",
          "data-selected:z-[1] data-selected:border-primary data-selected:bg-primary data-selected:text-on-primary",
          "data-selected:data-hovered:bg-primary-hover data-selected:data-pressed:bg-primary-pressed",
        ],
      },
      // Options that each need a line of explanation.
      cards: {
        options: "grid gap-2",
        option: [
          "block rounded-control border border-border px-3.5 py-3",
          "data-hovered:bg-surface-muted data-pressed:bg-border",
          "data-selected:border-primary data-selected:bg-primary data-selected:text-on-primary",
          "data-selected:data-hovered:bg-primary-hover data-selected:data-pressed:bg-primary-pressed",
        ],
      },
    },
  },
});

/**
 * One choice from a few. Arrow keys move between the options, as for native radios. With no
 * `value`, nothing is chosen yet; an error then sits between the label and the options (UX-20).
 */
export function RadioGroup<T extends string>({
  label,
  value,
  onChange,
  options,
  variant,
  description,
  errorMessage,
  isDisabled,
  className,
}: {
  label: string;
  value: T | null;
  onChange: (value: T) => void;
  /** `isDisabled` rules an option out, e.g. a wrong guess. */
  options: readonly { value: T; label: ReactNode; description?: string; isDisabled?: boolean }[];
  variant: "segmented" | "cards";
  /** A hint for the whole choice, between its label and the options (UX-20). */
  description?: string;
  /** Shown, and the group marked invalid, after a submit found nothing chosen (UX-20). */
  errorMessage?: string;
  /** Nothing can be chosen right now, e.g. while what was chosen is in use. */
  isDisabled?: boolean;
  /** Placement only. */
  className?: string;
}) {
  const s = styles({ variant });
  return (
    <AriaRadioGroup
      value={value}
      isInvalid={errorMessage !== undefined}
      isDisabled={isDisabled}
      onChange={(v) => {
        const picked = options.find((o) => o.value === v);
        if (picked) onChange(picked.value);
      }}
      className={className}
    >
      <Label className="mb-2 block font-semibold">{label}</Label>
      {description && (
        <Text slot="description" className="-mt-1 mb-2 block text-sm text-fg-muted">
          {description}
        </Text>
      )}
      <FieldError className="mb-2 block text-sm text-warning">{errorMessage}</FieldError>
      <div className={s.options()}>
        {options.map((o) => (
          <Radio
            key={o.value}
            value={o.value}
            isDisabled={o.isDisabled}
            className={s.option({ ruledOut: o.isDisabled })}
          >
            <span className={variant === "cards" ? "font-semibold" : undefined}>{o.label}</span>
            {o.description && (
              // UX-47: on the selected fill, the fill's own text colour.
              <span className="text-fg-muted group-data-selected:text-on-primary"> {o.description}</span>
            )}
          </Radio>
        ))}
      </div>
    </AriaRadioGroup>
  );
}
