import type { GameOutcome, GameSummary } from "@chess-teacher/contract";
import { gameOutcome, type Game, type SessionState } from "@chess-teacher/core";
import { m } from "../paraglide/messages.js";

const OUTCOME: Record<GameOutcome, () => string> = {
  won: m.games_won,
  lost: m.games_lost,
  drawn: m.games_drawn,
  ended: m.games_ended,
};

/** When a game was last played, as a list of games heads it ("15 Nov 2026, 12:00"). */
export const gameDate = (game: Pick<GameSummary, "updatedAt">, locale: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(game.updatedAt),
  );

/**
 * The facts a list of games gives about each one: the player's colour, how it ended and
 * whether it was imported ("As White", "Won", "Imported"). Said in words, not by colour (UX-36).
 */
export const gameFacts = (game: Pick<GameSummary, "userColour" | "outcome" | "source">): string[] => [
  game.userColour === "w" ? m.games_as_white() : m.games_as_black(),
  ...(game.outcome ? [OUTCOME[game.outcome]()] : []),
  ...(game.source === "played" ? [] : [m.games_imported()]),
];

/** How a finished game ended, in a sentence. */
export function resultText(game: Game, state: SessionState): string {
  switch (gameOutcome(state)) {
    case "won":
      return m.result_won();
    case "lost":
      return state.resigned ? m.result_resigned() : m.result_lost();
    case "drawn":
      return game.chess.isStalemate() ? m.result_stalemate() : m.result_draw();
    case "ended":
      return m.result_ended();
  }
}
