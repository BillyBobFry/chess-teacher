import { useMutation } from "@tanstack/react-query";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client.ts";
import { deleteGameMutation } from "../api/queries.ts";
import {
  answerDeleteConfirm,
  copyGamePgn,
  downloadGamePgn,
  saveTextFile,
  type Toast,
} from "../lib/game-actions.ts";
import { m } from "../paraglide/messages.js";
import { ConfirmDialog } from "../ui/Dialog.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu.tsx";

/**
 * A game's actions, behind a "…" button: download or copy its PGN, and delete it, last and set
 * apart. Deleting asks first, as it can't be undone (UX-15); a game still being played isn't
 * offered it. The PGN is made from the game as the server has it, asked for when it is wanted,
 * so a list of games doesn't load every game; the button is busy meanwhile (UX-12).
 */
export function GameActions({
  gameId,
  finished,
  label,
  toast,
  onDeleted,
}: {
  gameId: string;
  finished: boolean;
  /** The button's and the menu's name, saying which game on a row of a list (UX-24). */
  label: string;
  toast: Toast;
  /** Leaves the game once it is deleted: a list's row goes by itself, a game's page goes back. */
  onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [making, setMaking] = useState(false);
  const remove = useMutation(deleteGameMutation);
  const pgn = () => ({ load: api.game, site: window.location.origin, toast });
  const make = (action: () => Promise<void>) => {
    setMaking(true);
    void action().finally(() => setMaking(false));
  };

  return (
    <>
      <MenuTrigger>
        <IconButton icon={Ellipsis} label={label} isPending={making} />
        <Menu label={label}>
          <MenuItem onAction={() => make(() => downloadGamePgn(gameId, { ...pgn(), save: saveTextFile }))}>
            {m.game_action_download()}
          </MenuItem>
          <MenuItem
            onAction={() => make(() => copyGamePgn(gameId, { ...pgn(), clipboard: navigator.clipboard }))}
          >
            {m.game_action_copy()}
          </MenuItem>
          {/* Hidden, not disabled (UX-54): only a finished game can be deleted here. */}
          {finished && <MenuSeparator />}
          {finished && (
            <MenuItem tone="critical" onAction={() => setConfirming(true)}>
              {m.game_action_delete()}
            </MenuItem>
          )}
        </Menu>
      </MenuTrigger>
      <ConfirmDialog
        open={confirming}
        title={m.confirm_delete_title()}
        body={m.confirm_delete_body()}
        confirmLabel={m.confirm_delete_confirm()}
        cancelLabel={m.confirm_delete_cancel()}
        pending={remove.isPending}
        onClose={(confirmed) => {
          // Kept, the dialog closes at once; confirmed, once the game is deleted, so a failure can
          // be tried again from it. Esc while it is deleted closes it, and the toast says how it went.
          if (!confirmed) setConfirming(false);
          void answerDeleteConfirm(confirmed, gameId, { remove: remove.mutateAsync, toast, onDeleted }).then(
            (answer) => answer === "deleted" && setConfirming(false),
          );
        }}
      />
    </>
  );
}
