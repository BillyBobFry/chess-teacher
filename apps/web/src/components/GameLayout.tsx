import type { CSSProperties, ReactNode } from "react";
import { Drawer } from "../ui/Drawer.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";

/**
 * The status line above the board, as screens and their skeletons lay it out (UX-27). A `tall`
 * one has room for a control beside the status, 44px high (UX-23) rather than a line of text, and
 * `extra` is what it adds to the line's height, for `GameLayout`'s `extra`.
 */
export const STATUS_LINE = {
  line: { row: "flex min-h-[1.5em] items-center justify-between gap-2 font-semibold", extra: "0rem" },
  tall: { row: "flex min-h-11 items-center justify-between gap-2 font-semibold", extra: "1.25rem" },
} as const;

/** How a screen's status line is laid out, by its `STATUS_LINE` key. */
export type StatusLine = keyof typeof STATUS_LINE;

/**
 * A game screen: the board as large as fits, and the panel beside it (a sidebar) or under it
 * (a drawer that fills the rest of the screen and expands over the board). The page itself
 * never scrolls; the panel does. Fills the height it's given, so its `Shell` is a game one.
 */
export function GameLayout({
  board,
  extra,
  panel,
  panelLabel,
  expanded,
  onExpandedChange,
}: {
  /** The board, with the status line above it and anything that belongs under it. */
  board: ReactNode;
  /**
   * The height of what `board` holds beyond the board and a status line of one line of text
   * (what is under the board, a `tall` status line's extra), as a CSS length ("0rem" for nothing),
   * so the board leaves room for it instead of pushing it out of view.
   */
  extra: string;
  panel: ReactNode;
  panelLabel: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  return (
    // A size container: the board and the drawer measure the screen from it. `--peek` is the
    // least the collapsed drawer shows: its handle, a heading row and a couple of moves.
    // `--narrow` is 1 below the wide breakpoint, for an `extra` that holds more there.
    <main
      className="flex min-h-0 flex-1 flex-col [--narrow:1] [--peek:11rem] [container-type:size] wide:flex-row wide:[--narrow:0]"
      style={{ "--extra": extra } as CSSProperties}
    >
      {/* Using the board means playing: put the drawer away so all of it shows (UX-105).
          Isolated, so the board's own layers (a replay's arrow) stay under the drawer. */}
      <div
        className="isolate flex shrink-0 justify-center px-4 pt-3 pb-2 wide:min-w-0 wide:flex-1 wide:items-[safe_center] wide:overflow-y-auto wide:p-6 wide:[container-type:size]"
        onPointerDown={() => onExpandedChange(false)}
      >
        {/* As wide as the space allows, and short enough to leave the status line and the
            drawer's least room below it. */}
        <div className="flex w-[min(100cqi_-_2rem,100cqb_-_var(--peek)_-_3.5rem_-_var(--extra))] flex-col gap-2 wide:w-[min(100cqi,100cqb_-_2.5rem_-_var(--extra),48rem)]">
          {board}
        </div>
      </div>
      <Drawer
        label={panelLabel}
        expanded={expanded}
        onExpandedChange={onExpandedChange}
        className="min-h-(--peek) flex-1 wide:w-80 wide:flex-none wide:lg:w-100"
      >
        {panel}
      </Drawer>
    </main>
  );
}

/**
 * A game screen on its way (UX-27): the same layout, with the board, and the status line above it
 * when the screen has one, as bars. `panel` is the shape of what the panel will hold.
 */
export function GameLayoutSkeleton({
  label,
  statusLine,
  extra,
  panel,
  panelLabel,
  expanded,
  onExpandedChange,
}: {
  /** What is loading, read out in its place. */
  label: string;
  /** The status line the screen shows above the board, if it has one. */
  statusLine: StatusLine | null;
  /** As `GameLayout`'s: room kept beside the board, so the board comes at its final size. */
  extra: string;
  panel: ReactNode;
  panelLabel: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  return (
    <GameLayout
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      panelLabel={panelLabel}
      extra={extra}
      board={
        <Skeleton label={label}>
          {/* As the board column lays out the real ones: the status line, the column's gap, and
              the board's square (`.board`, no margin of its own). */}
          <div className="flex flex-col gap-2">
            {statusLine && (
              <div className={STATUS_LINE[statusLine].row}>
                <SkeletonText className="w-2/5" />
              </div>
            )}
            <SkeletonBlock className="aspect-square w-full" />
          </div>
        </Skeleton>
      }
      panel={panel}
    />
  );
}
