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

/** How a game ended, in a word. */
export const outcomeText = (outcome: GameOutcome): string => OUTCOME[outcome]();

/** How a chart marks a game by its result; "none" for one stopped early or still being played. */
export type ChartResult = Exclude<GameOutcome, "ended"> | "none";

export const chartResult = (outcome: GameOutcome | null): ChartResult =>
  outcome === null || outcome === "ended" ? "none" : outcome;

/** A chart's result in words, for its key and the picked game (UX-36). */
export const chartResultText = (result: ChartResult): string =>
  result === "none" ? m.chart_no_result() : OUTCOME[result]();

/**
 * A game's date, as a list of games heads it ("15 Nov 2026, 12:00") and orders it: when an
 * imported game was played, otherwise when the game was last played here. A day alone when
 * the time isn't known.
 */
export function gameDate(game: GameWhen, locale: string): string {
  const { instant, dayOnly } = whenPlayed(game);
  return new Intl.DateTimeFormat(
    locale,
    dayOnly ? { dateStyle: "medium", timeZone: "UTC" } : { dateStyle: "medium", timeStyle: "short" },
  ).format(instant);
}

/**
 * The day `gameDate` shows for a game, as `2026-11-15`: a PGN's Date and its file's name, so
 * they agree with the list's row, late in the evening too.
 */
export function gameDay(game: GameWhen): string {
  const { instant, dayOnly } = whenPlayed(game);
  const parts = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(dayOnly && { timeZone: "UTC" }),
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

type GameWhen = Pick<GameSummary, "updatedAt" | "playedAt" | "playedTimeKnown">;

/**
 * When an imported game was played, otherwise when the game was last played here. A day alone
 * is held at midnight UTC, so it is read in UTC, never a day out; an instant, on the player's clock.
 */
function whenPlayed(game: GameWhen): { instant: Date; dayOnly: boolean } {
  return {
    instant: new Date(game.playedAt ?? game.updatedAt),
    dayOnly: game.playedAt !== null && !game.playedTimeKnown,
  };
}

/** An imported game's fact: the site it came from, or PGN for a game from no site we know. */
const IMPORTED: Record<ImportedSource, () => string> = {
  pgn: m.games_source_pgn,
  lichess: m.games_source_lichess,
  chesscom: m.games_source_chesscom,
};

/**
 * The facts a list of games gives about each one: the player's colour, how it ended and, for an
 * imported game, where it came from, and for a test game that it was one ("As White", "Won",
 * "Lichess", "Test game"). Said in words, not by colour (UX-36).
 */
export const gameFacts = (
  game: Pick<GameSummary, "userColour" | "outcome" | "source" | "mode">,
): string[] => [
  game.userColour === "w" ? m.games_as_white() : m.games_as_black(),
  ...(game.outcome ? [OUTCOME[game.outcome]()] : []),
  ...(isImportedSource(game.source) ? [IMPORTED[game.source]()] : []),
  ...(game.mode === "test" ? [m.games_test()] : []),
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
