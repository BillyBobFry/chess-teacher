import { pgnFileName, writePgn } from "@chess-teacher/core";
import type { LoadedGame } from "../game/storage.ts";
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
