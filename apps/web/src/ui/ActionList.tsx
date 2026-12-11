import type { ReactNode } from "react";
import { GridList, GridListItem, type Key } from "react-aria-components";
import { pressable } from "./Button.tsx";

/** The list's top rule, and each row's box: shared with the skeleton, so it comes at the same size. */
const LIST = "border-t border-border";
const ROW = "min-h-11 border-b border-border px-1 py-2.5";

/**
 * Where there is hover, a row's actions show only while the row is hovered or focused, or while
 * what they opened is open or they are busy, so a long list isn't a column of buttons. On touch,
 * with no hover, they always show (UX-23). Hidden by opacity, not `display`, so keyboard focus
 * and screen readers still reach them. Each reveal has a selector stronger than the hiding one,
 * so the order Tailwind writes them in doesn't matter.
 */
const HOVER = "[@media(hover:hover)_and_(pointer:fine)]";
const REVEAL = [
  "flex shrink-0",
  // UX-25: a named property, settled, and none under reduced motion (UX-26).
  "transition-opacity duration-150 ease-settle motion-reduce:transition-none",
  `${HOVER}:opacity-0`,
  `${HOVER}:group-data-hovered:opacity-100 ${HOVER}:group-focus-within:opacity-100`,
  `${HOVER}:has-aria-expanded:opacity-100 ${HOVER}:has-data-pending:opacity-100`,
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
 * `actions` (a menu's button, say) sit at the row's end, inside it, revealed as `REVEAL` says;
 * arrow keys reach them from the row.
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
      {actions !== null && <div className={REVEAL}>{actions}</div>}
    </GridListItem>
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
