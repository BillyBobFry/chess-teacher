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
 * A field for a secret, such as a password or an API key: shown as dots, with a button at its end
 * that shows what was typed, to check it. It only ever shows what was typed here, never anything
 * saved; emptied (as after a save), it hides again. With `autoComplete` "off", as for an API key,
 * no browser offers to save it, fill one in or suggest one; a password passes "current-password"
 * or "new-password", so a browser can fill it in and save it.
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
  isRequired,
  minLength,
  autoComplete = "off",
  className,
}: {
  /** Shown above the field (UX-57). */
  label: string;
  /** A hint between the label and the field, which an error replaces (UX-20). */
  description?: string;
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
  /** Checked by the browser on submit, which marks the field invalid if it is empty. */
  isRequired?: boolean;
  /** The fewest characters the browser accepts on submit, as for a password. */
  minLength?: number;
  /** "current-password" or "new-password" for a password, so a browser can fill and save it. */
  autoComplete?: "off" | "current-password" | "new-password";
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
      autoComplete={autoComplete}
      isRequired={isRequired}
      minLength={minLength}
      {...(errorMessage !== undefined ? { isInvalid: true } : {})}
      className={["group flex flex-col gap-1", className].filter(Boolean).join(" ")}
    >
      <Label className="text-sm font-semibold">{label}</Label>
      {description && errorMessage === undefined && (
        <Text slot="description" className="text-sm text-fg-muted">
          {description}
        </Text>
      )}
      {/* UX-20: the error sits between the label and the field. */}
      <FieldError className="text-sm text-warning">{errorMessage}</FieldError>
      <Group
        className={[
          "flex min-h-11 w-full items-stretch rounded-control border border-border bg-surface text-fg",
          // The field is invalid after an error here or a failed browser check (`isRequired`,
          // `minLength`); it passes that to its input only, so the box round both reads it.
          "group-data-invalid:border-warning",
          // UX-22: a ring for keyboard focus only, round the field and its button together.
          "data-focus-visible:outline-2 data-focus-visible:outline-offset-1 data-focus-visible:outline-solid data-focus-visible:outline-primary",
        ].join(" ")}
      >
        <Input
          placeholder={placeholder}
          spellCheck="false"
          autoCapitalize="off"
          autoCorrect="off"
          // The box round it has the border; without one here, the browser's default border shows.
          className="min-w-0 flex-1 rounded-s-control border-0 bg-transparent px-3 py-2 text-fg outline-none [font:inherit] placeholder:text-fg-muted"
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
            // A 44px target (UX-23) in a box as tall as a text field's: it reaches over the box's
            // top and bottom border, with its fill kept inside them.
            "-my-px flex min-h-11 min-w-11 items-center justify-center rounded-e-control border-x-0 border-y border-transparent bg-transparent bg-clip-padding text-fg",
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
