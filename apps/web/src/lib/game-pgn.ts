import { identifyOpening, pgnFileName, writePgn, type OpeningBook } from "@chess-teacher/core";
import type { LoadedGame, SavedGame } from "../game/storage.ts";
import { m } from "../paraglide/messages.js";
import { gameDay } from "./result.ts";

/** A game's PGN: its text, and the name to save it under. */
export interface PgnFile {
  name: string;
  text: string;
}

/**
 * A game from the player's account as a PGN file. `site` is where it was played, this app's
 * address. The player is "You" and the app's opponent, or an imported game's, "Opponent": an
 * imported game's players' names aren't kept.
 */
export function gamePgn(
  game: Pick<
    LoadedGame,
    "state" | "finished" | "opponentRating" | "opening" | "updatedAt" | "playedAt" | "playedTimeKnown"
  >,
  site: string,
): PgnFile {
  const opponent = m.game_pgn_opponent();
  // The day the list of games shows it under.
  const date = gameDay(game);
  const text = writePgn({
    state: game.state,
    finished: game.finished,
    event: m.game_pgn_event(),
    site,
    date,
    players: { user: m.game_pgn_you(), opponent },
    opponentRating: game.opponentRating,
    opening: game.opening,
  });
  return { name: pgnFileName(date, opponent), text };
}

/**
 * A game just finished here as a PGN file, from the game on screen rather than the server's copy,
 * which the last save may not have reached yet. Its opening is named from `book` as the server
 * names it, and left out when the book didn't load; it is dated the day it `ended`, not the day it
 * is made.
 */
export function playedGamePgn(
  game: Pick<SavedGame, "state" | "opponentRating">,
  book: OpeningBook | null,
  ended: Date,
  site: string,
): PgnFile {
  const { state } = game;
  return gamePgn(
    {
      state,
      finished: true,
      opponentRating: game.opponentRating,
      opening: (book && identifyOpening(book, state.startFen, state.moves)?.name) ?? null,
      updatedAt: ended.toISOString(),
      playedAt: null,
      playedTimeKnown: false,
    },
    site,
  );
}

/**
 * When a game just finished here ended, for its PGN's date: the server's time of the save that
 * ended it, which the list of games dates it by, once `saved` has it; else `finishedAt`, when it
 * ended here, seconds before. A copy saved before then is from while it was played, or from an
 * ending before the game was taken back to a lesson.
 */
export function finishedGameEnd(
  saved: Pick<LoadedGame, "finished" | "updatedAt"> | undefined,
  finishedAt: Date,
): Date {
  const at = saved?.finished ? new Date(saved.updatedAt) : null;
  return at && at >= finishedAt ? at : finishedAt;
}
