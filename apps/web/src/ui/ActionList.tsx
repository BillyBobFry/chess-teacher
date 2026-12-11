import { useEffect, useRef, type ReactNode } from "react";
import { GridList, GridListItem, type Key } from "react-aria-components";
import { pressable } from "./Button.tsx";

/** The list's top rule, and each row's box: shared with the skeleton, so it comes at the same size. */
const LIST = "border-t border-border";
const ROW = "min-h-11 border-b border-border px-1 py-2.5";

/**
 * Where there is hover, a row's actions show only while the row is hovered, while it or they
 * have keyboard focus, or while what they opened is open or they are busy, so a long list isn't
 * a column of buttons. Focus from a click doesn't show them (UX-22). On touch, with no hover,
 * they always show (UX-23). Hidden by opacity, not `display`, so keyboard focus and screen
 * readers still reach them. Each reveal has a selector stronger than the hiding one, so the
 * order Tailwind writes them in doesn't matter. Every class is written out whole: Tailwind finds
 * them by reading this file, so one put together from parts is never generated.
 */
const REVEAL = [
  "flex shrink-0",
  // UX-25: a named property, settled, and none under reduced motion (UX-26).
  "transition-opacity duration-150 ease-settle motion-reduce:transition-none",
  "[@media(hover:hover)_and_(pointer:fine)]:opacity-0",
  "group-data-hovered:opacity-100 group-data-focus-visible:opacity-100 has-data-focus-visible:opacity-100",
  "has-aria-expanded:opacity-100 has-data-pending:opacity-100",
].join(" ");

/**
 * A list whose rows each open a page (a saved game, say). The whole row is the link; arrow
 * keys move between rows and Enter opens one.
 */
export function ActionList({
  label,
  children,
  className,
}: {
  /** The list's accessible name. */
  label: string;
  children: ReactNode;
  /** Placement only. */
  className?: string;
}) {
  return (
    <GridList aria-label={label} className={`${LIST} ${className ?? ""}`}>
      {children}
    </GridList>
  );
}

/**
 * One row of an `ActionList`, opening `href`. `textValue` is what a screen reader reads for it.
 * `actions` (a menu's button, say) sit at the row's end, inside it, revealed as `REVEAL` says.
 * The list stays one tab stop: a right arrow moves from the row to its actions, and a left
 * arrow or Esc goes back to the row. Closing a menu they opened puts focus back on its button.
 */
export function ActionListItem({
  id,
  href,
  textValue,
  actions,
  children,
}: {
  id: Key;
  href: string;
  textValue: string;
  /** Null for a row that only opens its page. */
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <GridListItem
      id={id}
      href={href}
      textValue={textValue}
      className={[
        ROW,
        "group flex items-center gap-2 text-fg",
        ...pressable,
        // UX-8: a neutral step on hover; UX-46: one more when pressed.
        "data-hovered:bg-surface-muted data-pressed:bg-border data-focus-visible:-outline-offset-2",
      ].join(" ")}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {actions !== null && <RowActions>{actions}</RowActions>}
    </GridListItem>
  );
}

/** The event React Aria's focus scopes send before putting focus back where it was. */
const RESTORE_FOCUS = "react-aria-focus-scope-restore";

/** A row's actions, at its end: Esc goes back to the row, and a menu they open gives focus back to them. */
function RowActions({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The list takes focus being put back on anything in it and puts it on the row instead, as
    // it reuses rows' elements when virtualized. Ours aren't: let it go back to what opened the menu.
    const keep = (e: Event) => e.stopPropagation();
    el.addEventListener(RESTORE_FOCUS, keep);
    return () => el.removeEventListener(RESTORE_FOCUS, keep);
  }, []);
  return (
    <div
      ref={ref}
      className={REVEAL}
      onKeyDown={(e) => {
        // Not from a menu they opened, which closes on Esc: React passes its keys up through
        // the portal it is drawn in.
        if (e.key !== "Escape" || !(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
        e.currentTarget.closest<HTMLElement>('[role="row"]')?.focus();
      }}
    >
      {children}
    </div>
  );
}

/**
 * An `ActionList` on its way, inside a `Skeleton`: `rows` rows in the same boxes as
 * `ActionListItem`'s, each holding `row`, the bars in the shape of a row's content.
 */
export function ActionListSkeleton({
  rows,
  row,
  className,
}: {
  rows: number;
  row: ReactNode;
  /** Placement only, as the list's. */
  className?: string;
}) {
  return (
    <div className={`${LIST} ${className ?? ""}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`block ${ROW}`}>
          {row}
        </div>
      ))}
    </div>
  );
}
