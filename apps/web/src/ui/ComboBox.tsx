import { Check, ChevronDown } from "lucide-react";
import {
  Button,
  ComboBox as AriaComboBox,
  FieldError,
  Group,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Text,
} from "react-aria-components";
import { pressable } from "./Button.tsx";
import { floatingPanel } from "./Popover.tsx";

const item = [
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-2.5 py-2 text-fg outline-none",
  // UX-8 and UX-46: a neutral step on hover or arrow-key focus, one more when pressed.
  "data-focused:bg-surface-muted data-hovered:bg-surface-muted data-pressed:bg-border",
].join(" ");

/**
 * A text field that also offers suggestions: whatever is typed is the value, and a suggestion,
 * picked from the list under it (its button, or the arrow keys), fills it in. For free text
 * with common answers, such as a model's name; not for a choice from a fixed list (`Select`).
 */
export function ComboBox({
  label,
  value,
  onChange,
  suggestions,
  description,
  errorMessage,
  className,
}: {
  /** Shown above the field (UX-57); also names the suggestions' button. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  suggestions: readonly string[];
  /** A hint between the label and the field, which an error replaces (UX-20). */
  description: string;
  /** Shown, and the field marked invalid, after a submit found it so (UX-20). */
  errorMessage?: string;
  /** Placement only (margin, width). */
  className?: string;
}) {
  return (
    <AriaComboBox
      allowsCustomValue
      // Every suggestion stays offered whatever is typed: they are few, and typing a model's
      // name shouldn't hide the others.
      defaultFilter={() => true}
      inputValue={value}
      onInputChange={onChange}
      {...(errorMessage !== undefined ? { isInvalid: true } : {})}
      className={["flex flex-col gap-1", className].filter(Boolean).join(" ")}
    >
      <Label className="text-sm font-semibold">{label}</Label>
      {errorMessage === undefined && (
        <Text slot="description" className="text-sm text-fg-muted">
          {description}
        </Text>
      )}
      {/* UX-20: the error sits between the label and the field. */}
      <FieldError className="text-sm text-warning">{errorMessage}</FieldError>
      <Group
        className={[
          "flex min-h-11 w-full items-stretch rounded-control border border-border bg-surface text-fg",
          "data-invalid:border-warning",
          // UX-22: a ring for keyboard focus only, round the field and its button together.
          "data-focus-visible:outline-2 data-focus-visible:outline-offset-1 data-focus-visible:outline-solid data-focus-visible:outline-primary",
        ].join(" ")}
      >
        <Input
          autoComplete="off"
          spellCheck="false"
          className="min-w-0 flex-1 rounded-s-control bg-transparent px-3 py-2 text-fg outline-none [font:inherit]"
        />
        <Button
          className={[
            ...pressable,
            "flex min-h-11 min-w-11 items-center justify-center rounded-e-control border-0 bg-transparent text-fg",
            "data-hovered:bg-surface-muted data-pressed:bg-border",
          ].join(" ")}
        >
          <ChevronDown aria-hidden className="size-5 shrink-0" />
        </Button>
      </Group>
      <Popover
        placement="bottom start"
        offset={4}
        className={`${floatingPanel} max-h-80 w-(--trigger-width) overflow-y-auto p-1.5`}
      >
        <ListBox className="outline-none">
          {suggestions.map((s) => (
            <ListBoxItem key={s} id={s} textValue={s} className={item}>
              {({ isSelected }) => (
                <>
                  <Check aria-hidden className={`size-5 shrink-0 ${isSelected ? "" : "invisible"}`} />
                  <span className="min-w-0 break-all">{s}</span>
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </AriaComboBox>
  );
}
