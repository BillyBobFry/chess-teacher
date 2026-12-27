/** What the board's address shows. */

/**
 * The game in progress, asked for as the app opens. `failed` is not the same as there being none:
 * the player may have one, which a new game would resign (UX-15). `retrying`, it is asked for again
 * after that, and the failure's screen stays: its Try again keeps the keyboard's focus.
 */
export type GameLoad = "loading" | "failed" | "retrying" | "loaded";

/**
 * With no game to show (a link, or a reload once the game is over) the address leads to Home; not
 * while a game starts, as it is on its way here, nor when it is only not known whether there is one.
 */
export function playView({
  load,
  hasGame,
  starting,
}: {
  load: GameLoad;
  hasGame: boolean;
  starting: boolean;
}): "game" | "loading" | "failed" | "home" {
  if (hasGame) return "game";
  if (load === "failed" || load === "retrying") return "failed";
  return load === "loading" || starting ? "loading" : "home";
}
