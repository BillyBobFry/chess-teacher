import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { Redo2, Undo2 } from "lucide-react";
import { m } from "../paraglide/messages.js";
import { IconButton } from "../ui/IconButton.tsx";
import { Kbd } from "../ui/Kbd.tsx";
import type { Orientation } from "./Board.tsx";
import { MoveList } from "./MoveList.tsx";

// Apple platforms use Cmd for shortcuts; everywhere else, Ctrl.
const APPLE = /Mac|iPhone|iPad/.test(navigator.platform);

/** The game's moves beside the board, with Undo and Redo and how to play. */
export function MovesPanel({
  startFen,
  moves,
  orientation,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: {
  startFen: string;
  moves: string[];
  orientation: Orientation;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}) {
  return (
    // The list scrolls and the rest stays put, so Undo and Redo are always in reach.
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 me-auto text-base">{m.panel_moves()}</h2>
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
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <MoveList startFen={startFen} moves={moves} orientation={orientation} replay={null} />
        <p className="muted small">{m.panel_play_hint()}</p>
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
