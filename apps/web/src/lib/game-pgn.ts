import type { GameRecord } from "@chess-teacher/contract";
import { pgnFileName, writePgn } from "@chess-teacher/core";
import { sessionState } from "../api/client.ts";
import { m } from "../paraglide/messages.js";

/**
 * A game from the player's account as a PGN file: its text, and the name to save it under.
 * `site` is where it was played, this app's address. The player is "You" and the app's
 * opponent, or an imported game's, "Opponent": an imported game's players' names aren't kept.
 */
export function gamePgn(game: GameRecord, site: string): { name: string; text: string } {
  const opponent = m.game_pgn_opponent();
  // When it was played: an imported game's own date, otherwise when it was last played here.
  const date = game.playedAt ?? game.updatedAt;
  const text = writePgn({
    state: sessionState(game),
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
