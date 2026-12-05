import { useEffect } from "react";

/**
 * Undo is Cmd/Ctrl+Z; redo is Cmd/Ctrl+Shift+Z or Ctrl+Y. Cmd+Y is left alone: on a Mac it's
 * the browser's History. Text fields, editable text, dialogs and menus keep their own
 * shortcuts: a native `<dialog>` and anything with role `dialog`, `alertdialog` or `menu` (React
 * Aria's dialogs are a `<section role="alertdialog">`), so the game never steps behind a modal.
 */
export function stepKey(e: KeyboardEvent): "undo" | "redo" | null {
  if (e.defaultPrevented || e.altKey || !(e.metaKey || e.ctrlKey)) return null;
  const target = e.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('input, textarea, select, dialog, [role="dialog"], [role="alertdialog"], [role="menu"]'))
  )
    return null;
  const key = e.key.toLowerCase();
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  if (key === "y" && e.ctrlKey && !e.metaKey && !e.shiftKey) return "redo";
  return null;
}

/** The undo and redo shortcuts, anywhere on the page. */
export function useUndoShortcuts(undo: () => void, redo: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const step = stepKey(e);
      if (!step) return;
      e.preventDefault();
      if (step === "undo") undo();
      else redo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);
}
