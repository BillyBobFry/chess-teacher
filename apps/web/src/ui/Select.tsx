import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select as AriaSelect,
  SelectValue,
  Text,
} from "react-aria-components";
import { pressable, secondaryLook } from "./Button.tsx";
import { floatingPanel } from "./Popover.tsx";

const item = [
  "flex min-h-11 cursor-pointer items-start gap-2 rounded-control px-2.5 py-2 text-fg outline-none",
  // UX-8 and UX-46: a neutral step on hover or arrow-key focus, one more when pressed.
  "data-focused:bg-surface-muted data-hovered:bg-surface-muted data-pressed:bg-border",
].join(" ");

/**
 * One choice from more options than radio buttons can show at once (UX-56). The options open in
 * a list under the field; the chosen one has a check beside it (UX-36). An option's
 * `description` is a line under its label in the list. The field's `description` sits under the
 * control and is read out with it, as a `Slider`'s does, so it can say what the choice means as
 * it changes.
 */
export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
  description,
  isDisabled,
  className,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string; description?: string }[];
  /** Text, or text with a link in it (to read more about the choice). */
  description: ReactNode;
  /** Nothing can be chosen right now; `description` says why (UX-12). */
  isDisabled?: boolean;
  /** Placement only. */
  className?: string;
}) {
  return (
    <AriaSelect
      selectedKey={value}
      onSelectionChange={(key) => {
        const picked = options.find((o) => o.value === key);
        if (picked) onChange(picked.value);
      }}
      isDisabled={isDisabled}
      className={["flex max-w-md flex-col gap-1", className].filter(Boolean).join(" ")}
    >
      <Label className="font-semibold">{label}</Label>
      <Button
        className={[
          ...pressable,
          ...secondaryLook,
          "flex w-full items-center justify-between gap-2 px-3 py-2 text-start",
        ].join(" ")}
      >
        <SelectValue className="truncate">{({ selectedText }) => selectedText}</SelectValue>
        <ChevronDown aria-hidden className="size-5 shrink-0" />
      </Button>
      <Text slot="description" className="text-sm text-fg-muted">
        {description}
      </Text>
      <Popover
        placement="bottom start"
        offset={4}
        className={`${floatingPanel} max-h-80 w-(--trigger-width) overflow-y-auto p-1.5`}
      >
        <ListBox className="outline-none">
          {options.map((o) => (
            <ListBoxItem key={o.value} id={o.value} textValue={o.label} className={item}>
              {({ isSelected }) => (
                <>
                  <Check aria-hidden className={`size-5 shrink-0 ${isSelected ? "" : "invisible"}`} />
                  <span className="flex min-w-0 flex-col">
                    <Text slot="label" className={isSelected ? "font-semibold" : undefined}>
                      {o.label}
                    </Text>
                    {o.description && (
                      <Text slot="description" className="text-sm text-fg-muted">
                        {o.description}
                      </Text>
                    )}
                  </span>
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}
