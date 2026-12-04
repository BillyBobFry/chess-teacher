/**
 * How far a long task has gone: the native `<progress>`, which assistive technology reads as a
 * progress bar. Only its colour and width are styled, so the browser keeps drawing it.
 */
export function ProgressBar({
  value,
  max,
  label,
  className,
}: {
  value: number;
  max: number;
  /** Its accessible name. */
  label: string;
  /** Placement only. */
  className?: string;
}) {
  return (
    <progress
      value={value}
      max={max}
      aria-label={label}
      className={["block w-full accent-primary", className].filter(Boolean).join(" ")}
    />
  );
}
