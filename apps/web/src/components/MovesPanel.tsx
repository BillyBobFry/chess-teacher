import { openingChoice, type GameMode } from "@chess-teacher/core";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { Redo2, Undo2 } from "lucide-react";
import { openingText } from "../lib/openings.ts";
import { m } from "../paraglide/messages.js";
import { IconButton } from "../ui/IconButton.tsx";
import { Kbd } from "../ui/Kbd.tsx";
import { SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import type { Orientation } from "./Board.tsx";
import { MoveList } from "./MoveList.tsx";
import { OpeningPageLink } from "./OpeningPageLink.tsx";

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
  openingChoiceId,
  mode,
}: {
  startFen: string;
  moves: string[];
  orientation: Orientation;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** The id of the opening the game started from (`SessionState.openingChoice`), or null. */
  openingChoiceId: string | null;
  mode: GameMode;
}) {
  const started = openingChoiceId === null ? null : openingText(openingChoiceId);
  const choice = openingChoiceId === null ? undefined : openingChoice(openingChoiceId);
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
      <div className={LIST} data-drawer-scroller>
        {started && choice && (
          <p className="muted small">
            {/* Its page opens in this tab: the game is saved after every move, and the header
                leads back to it. */}
            <ParaglideMessage
              message={m.game_opening}
              inputs={started}
              markup={{
                opening: ({ children }) => <OpeningPageLink name={choice.name}>{children}</OpeningPageLink>,
              }}
            />
          </p>
        )}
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
