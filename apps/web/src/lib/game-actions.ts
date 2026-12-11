/**
 * What a game's actions menu does, apart from the menu: its PGN downloaded or copied, and the
 * game deleted once the player has confirmed it. The browser's parts (the clipboard, saving a
 * file) and the requests are passed in.
 */

import type { GameRecord } from "@chess-teacher/contract";
import { m } from "../paraglide/messages.js";
import type { ToastMessage } from "../ui/Toast.tsx";
import { gamePgn } from "./game-pgn.ts";

export type Toast = (text: string, tone: ToastMessage["tone"]) => void;

interface PgnDeps {
  /** The game as the server has it, asked for when the player asks for its PGN. */
  load: (id: string) => Promise<GameRecord>;
  /** This app's address, the PGN's Site. */
  site: string;
  toast: Toast;
}

/** The game's PGN file, or null, said with a toast, when the game didn't load. */
async function pgnFile(id: string, { load, site, toast }: PgnDeps) {
  try {
    return gamePgn(await load(id), site);
  } catch {
    toast(m.game_pgn_load_failed(), "critical");
    return null;
  }
}

/** Copies the game's PGN, saying whether it was copied: the clipboard can refuse it. */
export async function copyGamePgn(
  id: string,
  deps: PgnDeps & { clipboard: Pick<Clipboard, "writeText"> },
): Promise<void> {
  const file = await pgnFile(id, deps);
  if (!file) return;
  try {
    await deps.clipboard.writeText(file.text);
    deps.toast(m.game_pgn_copied(), "success");
  } catch {
    deps.toast(m.game_pgn_copy_failed(), "critical");
  }
}

/** Saves the game's PGN as a file. The browser shows the download, so nothing more is said. */
export async function downloadGamePgn(
  id: string,
  deps: PgnDeps & { save: (file: { name: string; text: string }) => void },
): Promise<void> {
  const file = await pgnFile(id, deps);
  if (file) deps.save(file);
}

/** Saves text as a file in the browser's downloads. */
export function saveTextFile({ name, text }: { name: string; text: string }): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/x-chess-pgn" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  // After the click has started the download, which reads the file first.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * The player's answer to "Delete this game?". Confirmed, the game is deleted, which is said,
 * and `onDeleted` leaves it. When it couldn't be, that is said and the question stays, to be
 * answered again ("failed").
 */
export async function answerDeleteConfirm(
  confirmed: boolean,
  id: string,
  deps: { remove: (id: string) => Promise<unknown>; toast: Toast; onDeleted: () => void },
): Promise<"kept" | "deleted" | "failed"> {
  if (!confirmed) return "kept";
  try {
    await deps.remove(id);
  } catch {
    deps.toast(m.game_delete_failed(), "critical");
    return "failed";
  }
  deps.toast(m.game_deleted(), "success");
  deps.onDeleted();
  return "deleted";
}
