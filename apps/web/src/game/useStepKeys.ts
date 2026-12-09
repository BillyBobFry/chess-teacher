import { useEffect } from "react";

/**
 * Where focus is, the arrow keys, Home and End already mean something (the board's squares,
 * a slider, a menu), so they don't step the replay.
 */
const KEEPS_KEYS =
  "input, textarea, select, dialog, [role=dialog], [role=grid], [role=slider], [role=menu], [role=listbox], [role=radiogroup], [role=tablist], [role=toolbar]";

/**
 * The arrow keys step a line of moves back and forward, Home and End go to its start and end,
 * wherever on the page focus is, unless the keys mean something there. A `Stepper` with
 * `shortcuts` says so.
 */
export function useStepKeys(step: number, total: number, go: (step: number) => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest(KEEPS_KEYS))) return;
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
      if (to === null) return;
      e.preventDefault();
      go(to);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step, total, go]);
}
