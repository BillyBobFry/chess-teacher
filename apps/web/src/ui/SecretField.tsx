import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import {
  FieldError,
  Group,
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  ToggleButton,
} from "react-aria-components";
import { pressable } from "./Button.tsx";

/**
 * A field for a secret that isn't a password to remember, such as an API key: shown as dots, with
 * a button at its end that shows what was typed, to check it. It only ever shows what was typed
 * here, never anything saved; emptied (as after a save), it hides again. No browser offers to
 * save it, fill one in or suggest one ("new-password" would).
 */
export function SecretField({
  label,
  description,
  errorMessage,
  placeholder,
  value,
  onChange,
  onBlur,
  name,
  revealLabel,
  className,
}: {
  /** Shown above the field (UX-57). */
  label: string;
  /** A hint between the label and the field, which an error replaces (UX-20). */
  description: string;
  /** Shown, and the field marked invalid, after a submit found it so (UX-20). */
  errorMessage?: string;
  /** An example of the secret's form; never one that looks saved. */
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name: string;
  /** The button's name ("Show key"); it is announced as pressed while the secret shows. */
  revealLabel: string;
  /** Placement only (margin, width). */
  className?: string;
}) {
  const [shown, setShown] = useState(false);
  // Hidden again once emptied, so the next secret typed starts hidden.
  if (shown && !value) setShown(false);
  return (
    <AriaTextField
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      name={name}
      type={shown ? "text" : "password"}
      autoComplete="off"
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
        // A text field passes its invalid state to its input only; the box round both shows it.
        isInvalid={errorMessage !== undefined}
        className={[
          "flex min-h-11 w-full items-stretch rounded-control border border-border bg-surface text-fg",
          "data-invalid:border-warning",
          // UX-22: a ring for keyboard focus only, round the field and its button together.
          "data-focus-visible:outline-2 data-focus-visible:outline-offset-1 data-focus-visible:outline-solid data-focus-visible:outline-primary",
        ].join(" ")}
      >
        <Input
          placeholder={placeholder}
          spellCheck="false"
          autoCapitalize="off"
          autoCorrect="off"
          className="min-w-0 flex-1 rounded-s-control bg-transparent px-3 py-2 text-fg outline-none [font:inherit] placeholder:text-fg-muted"
        />
        <ToggleButton
          aria-label={revealLabel}
          isSelected={shown}
          onChange={setShown}
          // Pressed with a pointer, focus stays in the field, to go on typing: showing what was
          // typed isn't leaving the field (`onBlur`).
          preventFocusOnPress
          className={[
            ...pressable,
            "flex min-h-11 min-w-11 items-center justify-center rounded-e-control border-0 bg-transparent text-fg",
            "data-hovered:bg-surface-muted data-pressed:bg-border",
          ].join(" ")}
        >
          {/* The eye says what pressing does now, as well as the pressed state (UX-36). */}
          {shown ? (
            <EyeOff aria-hidden className="size-5 shrink-0" />
          ) : (
            <Eye aria-hidden className="size-5 shrink-0" />
          )}
        </ToggleButton>
      </Group>
    </AriaTextField>
  );
}
