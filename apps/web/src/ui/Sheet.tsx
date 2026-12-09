import type { ReactNode } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";

/**
 * A panel over the page with room for a board and what goes with it, opened like a `Popover`
 * (`<PopoverTrigger><InlineButton>…</InlineButton><Sheet label="…">…</Sheet></PopoverTrigger>`).
 * A popover only has the room on one side of what opened it, half the screen at best; this
 * takes nearly all of it: along the bottom of a narrow screen, in the middle of a wider one.
 * Esc or a press outside closes it, and focus returns to the trigger. It appears without an
 * entrance (UX-25).
 *
 * Its content is laid out in a column as tall as the sheet, so a part of it (the board) can
 * shrink to the room left by the rest; past that, the whole scrolls.
 */
export function Sheet({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ModalOverlay
      isDismissable
      className="fixed inset-0 z-50 flex items-end justify-center bg-backdrop sm:items-center sm:p-4"
    >
      <Modal
        className={[
          "flex max-h-[calc(100dvh-3rem)] w-full flex-col border-t border-border bg-surface text-fg shadow-panel outline-none",
          "rounded-t-panel sm:max-h-full sm:max-w-[calc(21rem+2rem+2px)] sm:rounded-panel sm:border",
        ].join(" ")}
      >
        <Dialog
          aria-label={label}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] outline-none"
        >
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
