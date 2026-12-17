import { identifyOpening, type GameMode } from "@chess-teacher/core";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { Redo2, Undo2 } from "lucide-react";
import { useMemo } from "react";
import { openingPageFor, useOpeningRegistry } from "../lib/opening-pages.ts";
import { namedBookExit, openingSide, useOpeningBook } from "../lib/openings.ts";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { IconButton } from "../ui/IconButton.tsx";
import { Kbd } from "../ui/Kbd.tsx";
import { SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import type { Orientation } from "./Board.tsx";
import { MoveList } from "./MoveList.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

/** The panel's column, and its heading row, shared with the skeleton. */
const PANEL = "flex min-h-0 flex-1 flex-col gap-2";
const HEADING_ROW = "flex flex-wrap items-center gap-2";
/** The list's scroller. It keeps its scrollbar's room, so the list doesn't narrow when the moves
 * outgrow it (UX-27); marked `data-drawer-scroller` wherever it's used, so the drawer leaves it the
 * gutter. */
const LIST = "relative min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-stable";

// Apple platforms use Cmd for shortcuts; everywhere else, Ctrl.
const APPLE = /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The game's moves beside the board, with Undo and Redo and how to play. A test game has no Undo
 * or Redo: nothing in it is ever taken back, so they'd never do anything (UX-54).
 */
export function MovesPanel({
  startFen,
  moves,
  orientation,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  mode,
}: {
  startFen: string;
  moves: string[];
  orientation: Orientation;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  mode: GameMode;
}) {
  return (
    // The list scrolls and the rest stays put, so Undo and Redo are always in reach.
    <div className={PANEL}>
      <div className={HEADING_ROW}>
        <h2 className="m-0 me-auto text-base">{m.panel_moves()}</h2>
        {mode === "standard" && (
          <>
            <IconButton
              icon={Undo2}
              label={m.moves_undo()}
              shortcut={APPLE ? m.shortcut_undo_apple() : m.shortcut_undo()}
              aria-keyshortcuts="Control+Z Meta+Z"
              onPress={onUndo}
              isDisabled={!canUndo}
            />
            <IconButton
              icon={Redo2}
              label={m.moves_redo()}
              shortcut={APPLE ? m.shortcut_redo_apple() : m.shortcut_redo()}
              aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
              onPress={onRedo}
              isDisabled={!canRedo}
            />
          </>
        )}
      </div>
      {/* Above the list, not in it: the list scrolls to its last move as the game goes, and the
          collapsed drawer still shows this line. */}
      <LiveOpening startFen={startFen} moves={moves} orientation={orientation} />
      <div className={LIST} data-drawer-scroller>
        <MoveList startFen={startFen} moves={moves} orientation={orientation} replay={null} />
        <p className="muted small">{mode === "test" ? m.panel_test_hint() : m.panel_play_hint()}</p>
        <p className="muted small">
          <ParaglideMessage
            message={m.board_keyboard_hint}
            inputs={{}}
            markup={{ kbd: ({ children }) => <Kbd>{children}</Kbd> }}
          />
        </p>
      </div>
    </div>
  );
}

/**
 * The opening the game is in, named from both sides' moves as the review names it (UX-113), so
 * the player can read about it while playing: its page opens in a new tab, the game left as it
 * is (UX-112). Once the game has left the book it keeps the last name and says where. Nothing
 * until the book names a move, and no room kept for it: the book loads with the game, and a
 * game from another start has no name.
 */
function LiveOpening({
  startFen,
  moves,
  orientation,
}: {
  startFen: string;
  moves: readonly string[];
  /** The player's side. */
  orientation: Orientation;
}) {
  const book = useOpeningBook();
  const registry = useOpeningRegistry();
  // Once the game has left the book, the name it had then: a later transposition into another
  // named line isn't the opening the game played.
  const named = useMemo(() => {
    if (!book) return null;
    const exit = namedBookExit(book, startFen, moves);
    const name = exit ? exit.opening : (identifyOpening(book, startFen, moves)?.name ?? null);
    return name === null ? null : { book, name, exit };
  }, [book, startFen, moves]);
  if (!named) return null;
  const { name, exit } = named;
  const page = openingPageFor(registry, name);
  const side = openingSide(named.book, name);
  return (
    // As tall as the link will be on a touch screen, so the line doesn't grow when the registry
    // loads and the name becomes one (UX-27).
    <p data-live-opening className="m-0 flex flex-wrap items-center gap-x-2 small pointer-coarse:min-h-11">
      {page ? (
        <NewTabLink href={hrefOf({ page: "opening", id: page.id })}>{name}</NewTabLink>
      ) : (
        <span>{name}</span>
      )}
      {side && (
        // In words, not a colour (UX-36): short on screen, whole for screen readers. A chip in text,
        // a fill with no border, so it doesn't read as a control; on a fill, `fg` (UX-47).
        <span className="rounded-inline bg-surface-muted px-1.5 text-xs leading-5 text-fg">
          <span aria-hidden>{side === orientation ? m.live_opening_yours() : m.live_opening_theirs()}</span>
          <span className="sr-only">
            {side === orientation ? m.live_opening_yours_label() : m.live_opening_theirs_label()}
          </span>
        </span>
      )}
      {exit && (
        <span className="muted">
          {m.live_opening_left_book({ move: String(Math.floor(exit.ply / 2) + 1) })}
        </span>
      )}
    </p>
  );
}

/**
 * The moves panel on its way (UX-27): its heading with Undo and Redo, and a few moves. Bars only,
 * hidden from screen readers: the board's skeleton says what is loading.
 */
export function MovesPanelSkeleton() {
  return (
    <div aria-hidden className={PANEL}>
      <div className={HEADING_ROW}>
        <SkeletonText className="me-auto w-16" />
        <SkeletonBlock className="size-11 rounded-control" />
        <SkeletonBlock className="size-11 rounded-control" />
      </div>
      {/* The list's scroller, as the panel's, so the drawer gives up its gutter here too and the
          heading row doesn't move when the panel arrives. */}
      <div className={LIST} data-drawer-scroller>
        <div className="flex flex-col gap-2">
          <SkeletonText className="w-1/2" />
          <SkeletonText className="w-1/2" />
          <SkeletonText className="w-1/3" />
        </div>
      </div>
    </div>
  );
}
