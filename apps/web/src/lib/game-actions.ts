/**
 * What a game's actions menu does, apart from the menu: its PGN downloaded or copied, and the
 * game deleted once the player has confirmed it. The browser's parts (the clipboard, saving a
 * file) and the requests are passed in.
 */

import { m } from "../paraglide/messages.js";
import type { ToastMessage } from "../ui/Toast.tsx";
import type { PgnFile } from "./game-pgn.ts";

export type Toast = (text: string, tone: ToastMessage["tone"]) => void;

/** Says when the game didn't load, so there is no PGN; true when there is. */
async function made(file: Promise<PgnFile>, toast: Toast): Promise<boolean> {
  try {
    await file;
    return true;
  } catch {
    toast(m.game_pgn_load_failed(), "critical");
    return false;
  }
}

/** The browser's clipboard, passed in. */
export interface ClipboardDeps {
  /** Undefined outside a secure context. */
  clipboard: Pick<Clipboard, "write" | "writeText"> | undefined;
  ClipboardItem: typeof ClipboardItem | null;
}

/**
 * Writes text to the clipboard; throws when it can't. The clipboard is written at once, with the
 * text still on its way: Safari takes a write only while the press that asked for it is being
 * handled, and a `ClipboardItem` can be given text it waits for. Where there is no
 * `ClipboardItem`, the text is written once it is made.
 */
export async function writeClipboard(text: Promise<string>, { clipboard, ClipboardItem }: ClipboardDeps) {
  // A write can throw at once, as well as refuse later.
  if (!clipboard) throw new Error("no clipboard");
  await (ClipboardItem
    ? clipboard.write([
        new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) }),
      ])
    : text.then((t) => clipboard.writeText(t)));
}

/** Copies the game's PGN, saying whether it was copied: the clipboard can refuse it. */
export async function copyGamePgn(
  file: Promise<PgnFile>,
  deps: ClipboardDeps & { toast: Toast },
): Promise<void> {
  try {
    await writeClipboard(
      file.then((f) => f.text),
      deps,
    );
  } catch {
    // Said once: the game not loading, or else the clipboard refusing it.
    if (await made(file, deps.toast)) deps.toast(m.game_pgn_copy_failed(), "critical");
    return;
  }
  deps.toast(m.game_pgn_copied(), "success");
}

/** Saves the game's PGN as a file. The browser shows the download, so nothing more is said. */
export async function downloadGamePgn(
  file: Promise<PgnFile>,
  deps: { save: (file: PgnFile) => void; toast: Toast },
): Promise<void> {
  if (await made(file, deps.toast)) deps.save(await file);
}

/** Saves text as a file in the browser's downloads. */
export function saveTextFile({ name, text }: PgnFile): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/x-chess-pgn" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  // Long enough for the download the click started to read the file; some browsers do so late.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The player's answer to "Delete the game on…?". Confirmed, the game is deleted, `onDeleted`
 * leaves it, and then it is said. When it couldn't be, the message to show in the question, which
 * stays, to be answered again.
 */
export async function answerDeleteConfirm(
  confirmed: boolean,
  id: string,
  deps: { remove: (id: string) => Promise<unknown>; toast: Toast; onDeleted: () => void },
): Promise<"kept" | "deleted" | { error: string }> {
  if (!confirmed) return "kept";
  try {
    await deps.remove(id);
  } catch {
    return { error: m.game_delete_failed() };
  }
  // Left first: the news re-renders the page, which mustn't still be the deleted game's.
  deps.onDeleted();
  deps.toast(m.game_deleted(), "success");
  return "deleted";
}
