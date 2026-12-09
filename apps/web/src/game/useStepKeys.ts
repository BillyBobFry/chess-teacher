import { useEffect, type RefObject } from "react";

/**
 * Where focus is, the arrow keys, Home and End already mean something (the board's squares,
 * a slider, a menu), so they don't step the replay.
 */
const KEEPS_KEYS =
  "input, textarea, select, dialog, [role=dialog], [role=grid], [role=slider], [role=menu], [role=listbox], [role=radiogroup], [role=tablist], [role=toolbar]";

type StepKey = Pick<
  KeyboardEvent,
  "key" | "defaultPrevented" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"
>;

/**
 * The step a key goes to from `step` of `total`: the arrows back and forward, Home and End to
 * the start and end. Null for any other key, or one already handled or with a modifier.
 */
export function stepOf(e: StepKey, step: number, total: number): number | null {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const to =
    e.key === "ArrowLeft"
      ? step - 1
      : e.key === "ArrowRight"
        ? step + 1
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? total
            : null;
  return to === null ? null : Math.max(0, Math.min(to, total));
}

/**
 * The arrow keys step a line of moves back and forward, Home and End go to its start and end,
 * wherever on the page focus is, unless the keys mean something there. A `Stepper` with
 * `shortcuts` says so.
 */
export function useStepKeys(step: number, total: number, go: (step: number) => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest(KEEPS_KEYS))) return;
      const to = stepOf(e, step, total);
      if (to === null) return;
      e.preventDefault();
      go(to);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step, total, go]);
}

/**
 * The same keys, inside the dialog that holds `inside` (a line's popover), where the page's
 * keys leave them alone: wherever focus is in it, the dialog itself included.
 */
export function useDialogStepKeys(
  inside: RefObject<HTMLElement | null>,
  step: number,
  total: number,
  go: (step: number) => void,
) {
  useEffect(() => {
    const dialog = inside.current?.closest<HTMLElement>("[role=dialog]");
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const to = stepOf(e, step, total);
      if (to === null) return;
      e.preventDefault();
      go(to);
    };
    dialog.addEventListener("keydown", onKeyDown);
    return () => dialog.removeEventListener("keydown", onKeyDown);
  }, [inside, step, total, go]);
}
