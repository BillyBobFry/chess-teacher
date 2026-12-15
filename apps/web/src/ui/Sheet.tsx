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

/** Clear of a phone's notch and rounded corners, held sideways. */
const SIDES = "pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))]";

/**
 * A panel over the whole page, opened from something that isn't its trigger (a menu's item): as
 * tall as the screen, so on a phone nothing of it sits below the board. `header` stays in view
 * while `children` scrolls under it. Esc closes it, and it appears without an entrance (UX-25).
 */
export function FullSheet({
  label,
  isOpen,
  onOpenChange,
  header,
  children,
}: {
  label: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      className="fixed inset-0 z-50 flex justify-center bg-backdrop sm:p-4"
    >
      <Modal className="flex h-dvh w-full flex-col bg-surface text-fg shadow-panel outline-none sm:h-full sm:max-w-3xl sm:rounded-panel sm:border sm:border-border">
        <Dialog aria-label={label} className="flex min-h-0 flex-1 flex-col outline-none">
          <div className={`border-b border-border p-4 pt-[max(1rem,env(safe-area-inset-top))] ${SIDES}`}>
            {header}
          </div>
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] ${SIDES}`}
          >
            {children}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
