import { useMutation } from "@tanstack/react-query";
import { Ellipsis } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deleteGameMutation, queryClient, savedGameQuery } from "../api/queries.ts";
import type { SavedGame } from "../game/storage.ts";
import {
  answerDeleteConfirm,
  copyGamePgn,
  downloadGamePgn,
  saveTextFile,
  type Toast,
} from "../lib/game-actions.ts";
import { finishedGameEnd, playedGamePgn, type PgnFile } from "../lib/game-pgn.ts";
import { openingBookQuery } from "../lib/openings.ts";
import { m } from "../paraglide/messages.js";
import { ConfirmDialog } from "../ui/Dialog.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu.tsx";

/**
 * A game's actions, behind a "…" button: download or copy its PGN, and delete it, last and set
 * apart. Deleting asks first, in a `DeleteGameDialog` the page holds, as it can't be undone
 * (UX-15). The button is busy while the PGN is made (UX-12).
 */
export function GameActions({
  label,
  place,
  pgn,
  toast,
  onRequestDelete,
}: {
  /** The button's and the menu's name, saying which game on a row of a list (UX-24). */
  label: string;
  /**
   * `row`: on a row of a list, which opens the game itself, so the button is quiet and has no
   * tooltip (UX-24). `page`: beside the game's other buttons.
   */
  place: "row" | "page";
  /**
   * The game's PGN, asked for when it is wanted: a list of games loads it then, so it doesn't
   * load every game; a game's page has it already.
   */
  pgn: () => Promise<PgnFile>;
  toast: Toast;
  /**
   * Asks the player to confirm deleting the game. Null for a game still being played, which
   * isn't offered it: a game in progress is resigned, not deleted. Null too for a game just
   * finished here, which the player has only just played.
   */
  onRequestDelete: (() => void) | null;
}) {
  const [making, setMaking] = useState(false);
  const make = (action: Promise<void>) => {
    setMaking(true);
    void action.finally(() => setMaking(false));
  };

  return (
    <MenuTrigger>
      {place === "row" ? (
        <IconButton icon={Ellipsis} label={label} variant="quiet" tooltip={false} isPending={making} />
      ) : (
        <IconButton icon={Ellipsis} label={label} isPending={making} />
      )}
      <Menu label={label}>
        <MenuItem onAction={() => make(downloadGamePgn(pgn(), { save: saveTextFile, toast }))}>
          {m.game_action_download()}
        </MenuItem>
        <MenuItem
          onAction={() =>
            // Called here, while the press is handled, as the clipboard asks.
            make(
              copyGamePgn(pgn(), {
                clipboard: navigator.clipboard,
                ClipboardItem: typeof ClipboardItem === "undefined" ? null : ClipboardItem,
                toast,
              }),
            )
          }
        >
          {m.game_action_copy()}
        </MenuItem>
        {onRequestDelete && <MenuSeparator />}
        {onRequestDelete && (
          <MenuItem tone="critical" onAction={onRequestDelete}>
            {m.game_action_delete()}
          </MenuItem>
        )}
      </Menu>
    </MenuTrigger>
  );
}

/**
 * The actions of the game just finished, above its review where a past game's page has them
 * (UX-44). Not deleting it: the player has only just played it. Its PGN is made from the game on
 * screen, as saving it may still be on its way.
 */
export function FinishedGameActions({
  game,
  finishedAt,
  toast,
}: {
  game: Pick<SavedGame, "id" | "state" | "opponentRating">;
  /** When it ended here (`useGame`'s `finishedAt`). */
  finishedAt: Date;
  toast: Toast;
}) {
  return (
    <div className="mb-3 flex justify-end">
      <GameActions
        label={m.game_actions()}
        place="page"
        pgn={async () =>
          playedGamePgn(
            game,
            // The review has it loaded already; without it, the PGN just names no opening.
            await queryClient.fetchQuery(openingBookQuery).catch(() => null),
            finishedGameEnd(queryClient.getQueryData(savedGameQuery(game.id).queryKey), finishedAt),
            window.location.origin,
          )
        }
        toast={toast}
        onRequestDelete={null}
      />
    </div>
  );
}

/**
 * Asks before deleting a game (UX-15), named by `date`, as its row is; open while `game` isn't
 * null. Held by the page, outside any row, so the list being read again doesn't take it away.
 * Confirmed, it closes once the game is deleted; when that fails, it says why by its buttons,
 * to be tried again (UX-14).
 */
export function DeleteGameDialog({
  game,
  toast,
  onClose,
  onDeleted,
}: {
  game: { id: string; date: string } | null;
  toast: Toast;
  /** Kept, or the dialog closed some other way. */
  onClose: () => void;
  /** The game is deleted: the page leaves it, and puts focus somewhere that is still there. */
  onDeleted: (id: string) => void;
}) {
  const remove = useMutation(deleteGameMutation);
  const [error, setError] = useState<string | null>(null);
  // Which game's question is showing now, for an answer that comes after it closed.
  const showing = useRef<string | null>(null);
  useEffect(() => {
    showing.current = game?.id ?? null;
  }, [game?.id]);
  const close = () => {
    setError(null);
    onClose();
  };

  return (
    <ConfirmDialog
      open={game !== null}
      title={m.confirm_delete_title({ date: game?.date ?? "" })}
      body={m.confirm_delete_body()}
      confirmLabel={m.confirm_delete_confirm()}
      cancelLabel={m.confirm_delete_cancel()}
      pending={remove.isPending}
      error={error}
      onClose={(confirmed) => {
        if (!confirmed || !game) return close();
        const { id } = game;
        // Cleared first, so the same failure is read out again.
        setError(null);
        void answerDeleteConfirm(confirmed, id, {
          remove: remove.mutateAsync,
          toast,
          onDeleted: () => {
            setError(null);
            onDeleted(id);
          },
        }).then((answer) => {
          if (typeof answer === "string") return;
          // Closed (Esc) while it was deleted: no question left to say it in.
          if (showing.current === id) setError(answer.error);
          else toast(answer.error, "critical");
        });
      }}
    />
  );
}
