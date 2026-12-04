import { FieldError, Label, Text, TextArea as AriaTextArea, TextField } from "react-aria-components";

/**
 * Free text over several lines, with its label, an optional hint and its error. The error
 * replaces the hint, between the label and the field (UX-20). The field grows with what's in
 * it, between `rows` lines and about twice that, where the browser can (`field-sizing`);
 * elsewhere it stays `rows` lines and scrolls.
 */
export function TextArea({
  label,
  description,
  errorMessage,
  value,
  onChange,
  rows,
  className,
}: {
  /** Shown above the field (UX-57). */
  label: string;
  description?: string;
  /** Shown, and the field marked invalid, after a submit found it so (UX-20). */
  errorMessage?: string;
  value: string;
  onChange: (value: string) => void;
  rows: number;
  /** Placement only (margin, width, flex placement). */
  className?: string;
}) {
  return (
    <TextField
      value={value}
      onChange={onChange}
      isInvalid={errorMessage !== undefined}
      className={["flex flex-col gap-1", className].filter(Boolean).join(" ")}
    >
      <Label className="text-sm font-semibold">{label}</Label>
      {description && errorMessage === undefined && (
        <Text slot="description" className="text-sm text-fg-muted">
          {description}
        </Text>
      )}
      <FieldError className="text-sm text-warning">{errorMessage}</FieldError>
      <AriaTextArea
        rows={rows}
        spellCheck={false}
        style={{ minBlockSize: `${rows}lh`, maxBlockSize: `${rows * 2}lh` }}
        className={[
          "w-full rounded-control border border-border bg-surface px-3 py-2 font-mono text-sm text-fg [field-sizing:content]",
          "outline-none data-invalid:border-warning",
          "data-focus-visible:outline-2 data-focus-visible:outline-offset-1 data-focus-visible:outline-solid data-focus-visible:outline-primary",
        ].join(" ")}
      />
    </TextField>
  );
}
