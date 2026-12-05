import {
  isImportedSource,
  type GameOutcome,
  type GameSummary,
  type ImportedSource,
} from "@chess-teacher/contract";
import { gameOutcome, type Game, type SessionState } from "@chess-teacher/core";
import { m } from "../paraglide/messages.js";

const OUTCOME: Record<GameOutcome, () => string> = {
  won: m.games_won,
  lost: m.games_lost,
  drawn: m.games_drawn,
  ended: m.games_ended,
};

/**
 * A game's date, as a list of games heads it ("15 Nov 2026, 12:00") and orders it: when an
 * imported game was played, otherwise when the game was last played here. A day alone when
 * the time isn't known.
 */
export function gameDate(
  game: Pick<GameSummary, "updatedAt" | "playedAt" | "playedTimeKnown">,
  locale: string,
): string {
  if (game.playedAt !== null && !game.playedTimeKnown)
    // Held at midnight UTC: formatted in UTC, so it's never a day out.
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
      new Date(game.playedAt),
    );
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(game.playedAt ?? game.updatedAt),
  );
}

/** An imported game's fact: from the site it was fetched from, when it was; a paste says only "Imported". */
const IMPORTED: Record<ImportedSource, () => string> = {
  pgn: m.games_imported,
  lichess: m.games_imported_lichess,
  chesscom: m.games_imported_chesscom,
};

/**
 * The facts a list of games gives about each one: the player's colour, how it ended and
 * whether it was imported, and from where ("As White", "Won", "Imported from Lichess"). Said in
 * words, not by colour (UX-36).
 */
export const gameFacts = (game: Pick<GameSummary, "userColour" | "outcome" | "source">): string[] => [
  game.userColour === "w" ? m.games_as_white() : m.games_as_black(),
  ...(game.outcome ? [OUTCOME[game.outcome]()] : []),
  ...(isImportedSource(game.source) ? [IMPORTED[game.source]()] : []),
];

/**
 * How a finished game ended, in a sentence: by checkmate, by the player resigning, or, for a
 * game played elsewhere, as its source records it, which says who won but not how.
 */
export function resultText(game: Game, state: SessionState): string {
  switch (gameOutcome(state)) {
    case "won":
      return game.chess.isCheckmate() ? m.result_won() : m.result_won_recorded();
    case "lost":
      if (game.chess.isCheckmate()) return m.result_lost();
      return state.resigned ? m.result_resigned() : m.result_lost_recorded();
    case "drawn":
      return game.chess.isStalemate() ? m.result_stalemate() : m.result_draw();
    case "ended":
      return m.result_ended();
  }
}
