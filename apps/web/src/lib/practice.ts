import type { PracticeResponse } from "@chess-teacher/contract";
import {
  balanceOf,
  showsBetterLine,
  type FiredRule,
  type Lesson,
  type PracticeEvaluation,
  type PracticeResult,
  type PracticeVerdict,
} from "@chess-teacher/core";
import { m } from "../paraglide/messages.js";
import { balanceText } from "./balance.ts";
import { lineMoves, moveTitle } from "./moves.ts";

/** One answer to a practice position, as the engine and the rules judged it. */
export interface Attempt {
  move: string;
  verdict: PracticeVerdict;
  /** The engine's expected reply to it (a prediction), for explaining a miss. */
  reply: string | null;
  /** The lesson's rule as it fired on it, for explaining a miss. */
  fired: FiredRule | null;
  /** The engine's scores, from the player's side, of the best move, the answer and the move played. */
  scores: { best: number; move: number; original: number };
}

/** An answer as `evaluatePractice` measured it and `gradePractice` judged it. */
export const attemptOf = (
  move: string,
  verdict: PracticeVerdict,
  e: PracticeEvaluation & { reply: string | null; fired: FiredRule | null },
): Attempt => ({
  move,
  verdict,
  reply: e.reply,
  fired: e.fired,
  scores: { best: e.best, move: e.move, original: e.original },
});

/**
 * Where a practice position stands: waiting for an answer, checking one, showing a miss on the
 * board until the player asks to try again, or showing the answer.
 */
export type PracticeStep =
  | { kind: "answer"; misses: Attempt[] }
  | { kind: "checking"; move: string; misses: Attempt[] }
  | { kind: "retry"; misses: Attempt[] }
  | { kind: "reveal"; attempts: Attempt[]; result: PracticeResult };

/** How far a practice session has got: the position it is on, and how those before it went. */
export interface PracticeSession {
  index: number;
  results: PracticeResult[];
  /** When the player last moved on from a position, on this device's clock; 0 before that. */
  movedOnAt: number;
}

/** A session at its first position. */
export const NEW_PRACTICE: PracticeSession = { index: 0, results: [], movedOnAt: 0 };

/** The session once its position is answered, still showing the answer. */
export const answered = (s: PracticeSession, result: PracticeResult): PracticeSession => ({
  ...s,
  results: [...s.results, result],
});

/** The session on its next position, or past its last, at `at`. */
export const movedOn = (s: PracticeSession, at: number): PracticeSession => ({
  ...s,
  index: s.index + 1,
  movedOnAt: at,
});

/** Whether positions that weren't in the session were due by its end: enough for another now. */
export const moreDue = ({ nextDue }: PracticeResponse, s: PracticeSession): boolean =>
  nextDue !== null && Date.parse(nextDue) <= s.movedOnAt;

/** Answers a position allows: the first, and one more after a miss. */
const TRIES = 2;

/** What follows an answer: the answer shown, or after a first miss, one more try. */
export function afterAttempt(misses: Attempt[], attempt: Attempt): PracticeStep {
  const attempts = [...misses, attempt];
  if (attempt.verdict.pass)
    return { kind: "reveal", attempts, result: misses.length === 0 ? "first_try" : "second_try" };
  if (attempts.length < TRIES) return { kind: "retry", misses: attempts };
  return { kind: "reveal", attempts, result: "missed" };
}

/** How a miss is put to the player: one of the core's reasons, or the same idea as before. */
export type MissWording = "same_move" | "worse" | "short" | "same_idea";

/**
 * How to put a miss. A rule's own words about the move would name the principle, which waits for
 * the answer, so a miss only says it makes the same kind of mistake as the move played.
 */
export function missWording(attempt: Attempt): MissWording | null {
  if (attempt.verdict.pass) return null;
  if (attempt.verdict.why !== "rule") return attempt.verdict.why;
  return attempt.fired ? "same_idea" : "worse";
}

/** A UCI move from `fen` as the board writes it: chess.js's, with a lowercase promotion. */
const boardUci = (fen: string, uci: string) => lineMoves(fen, [uci.toLowerCase()])[0]?.lan;

/** Whether a move is the lesson's best move, however either is written. */
const isBest = (fen: string, uci: string, bestMove: string) => boardUci(fen, uci) === boardUci(fen, bestMove);

/**
 * The move the answer presents as the better one, on the board and in words. None when it is the
 * move played (a rule's lesson may have no better move), or when the lesson's rule ignores the
 * engine, whose best move may break the rule it teaches (`showsBetterLine`).
 */
export const betterMoveOf = (l: Lesson): string | null =>
  showsBetterLine(l) && l.bestMove !== l.userMove ? l.bestMove : null;

/**
 * The better move to present at an answer, on the board and in words: none when any try was the
 * better move itself graded a miss. The answer and the best move come from separate searches, so
 * the best can be graded a miss, and a miss is never called the best move.
 */
export const revealedBetter = (fen: string, attempts: Attempt[], better: string | null): string | null =>
  better !== null && attempts.some((a) => !a.verdict.pass && isBest(fen, a.move, better)) ? null : better;

/** A UCI move from `fen` as a title ("12. Nf3"). */
function titleOf(fen: string, uci: string): string {
  const move = lineMoves(fen, [uci])[0];
  return move ? moveTitle(move) : uci;
}

/**
 * The answer in one line, as plain text for the status: the move the player found, or the better
 * move after two misses, or, with no better move to name, only that it wasn't found. `better` is
 * the better move the answer presents (`revealedBetter`).
 */
export function practiceHeadline(
  fen: string,
  step: Extract<PracticeStep, { kind: "reveal" }>,
  better: string | null,
): string {
  const final = step.attempts.at(-1);
  if (step.result !== "missed" && final) {
    const move = titleOf(fen, final.move);
    return better !== null && isBest(fen, final.move, better)
      ? m.practice_correct_best({ move })
      : m.practice_correct_better({ move });
  }
  return better === null ? m.practice_missed_no_answer() : m.practice_answer({ move: titleOf(fen, better) });
}

/** A score in the whole pawns `balanceText` shows; null for a forced mate, which it doesn't count in pawns. */
function shownPawns(score: number): number | null {
  const balance = balanceOf(score);
  return balance.kind === "mate" ? null : Math.sign(balance.pawns) * Math.round(Math.abs(balance.pawns));
}

/** How one score compares with another as their ratings read, by the pawns shown when both are in pawns. */
interface Versus {
  by: "better" | "same" | "worse";
  pawns: number | null;
}

function versus(a: number, b: number): Versus {
  // Two ratings that read the same are the same to the player, whatever the centipawns say.
  if (balanceText(a) === balanceText(b)) return { by: "same", pawns: 0 };
  const pa = shownPawns(a);
  const pb = shownPawns(b);
  return { by: a > b ? "better" : "worse", pawns: pa === null || pb === null ? null : Math.abs(pa - pb) };
}

/**
 * A miss's rating before the answer: the player's move only, and which side of the move played it
 * falls. The move played isn't rated, so its rating can't hint at what it was, and an answer that
 * is the move played isn't rated at all. A rule's miss isn't compared: the rule judged it, not
 * the engine.
 */
export function missRating(
  attempt: Attempt,
  played: string,
): { rating: string; versus: string | null } | null {
  // Raw UCI on purpose: it matches how core judges `same_move`, so a move core calls the move
  // played is the one left unrated here.
  if (attempt.verdict.pass || attempt.move === played) return null;
  const rating = balanceText(attempt.scores.move);
  switch (attempt.verdict.why) {
    case "worse":
      return { rating, versus: m.practice_versus_no_better() };
    case "short":
      return {
        rating,
        versus:
          versus(attempt.scores.move, attempt.scores.original).by === "better"
            ? m.practice_versus_better()
            : m.practice_versus_no_worse(),
      };
    default:
      return { rating, versus: null };
  }
}

/** One row of the comparison at the answer: what the move is, the move, and the engine's rating. */
export interface ComparisonRow {
  label: string;
  move: string;
  rating: string;
}

/**
 * The comparison at the answer: the player's move, the move played and the better move it presents
 * (`revealedBetter`), rated by the engine, and one sentence on how the player's compares with the
 * others, in the pawns the ratings show. A player's move that is the best move or the move played
 * shows once, as theirs, and the sentence says which it is. With no better move to present, only
 * the player's and the move played. The sentence never calls a found move worse than the move
 * played: a rule's lesson passes a little below it, and that would contradict the verdict. Null
 * when nothing reads true.
 */
export function practiceComparison(
  fen: string,
  attempt: Attempt,
  played: string,
  bestMove: string | null,
): { rows: ComparisonRow[]; sentence: string | null } {
  const { best, move, original } = attempt.scores;
  const row = (label: string, uci: string, score: number) => ({
    label,
    move: uci,
    rating: balanceText(score),
  });
  const gameRow = row(m.practice_row_game(), played, original);

  if (bestMove !== null && attempt.verdict.pass && isBest(fen, attempt.move, bestMove)) {
    // Rated by the player's own score, which the sentence and the verdict were measured from.
    const vs = versus(move, original);
    return {
      rows: [row(m.practice_row_yours(), bestMove, move), gameRow],
      sentence:
        vs.by === "better" && vs.pawns !== null
          ? m.practice_compare_best_gain({ count: vs.pawns })
          : m.practice_compare_best(),
    };
  }

  const bestRows = bestMove === null ? [] : [row(m.practice_row_best(), bestMove, best)];
  if (attempt.move === played) {
    const gap = bestMove === null ? null : versus(best, original);
    return {
      rows: [row(m.practice_row_yours(), played, original), ...bestRows],
      sentence:
        gap?.by === "better" && gap.pawns !== null
          ? m.practice_compare_game_short({ count: gap.pawns })
          : m.practice_compare_game(),
    };
  }

  return {
    rows: [row(m.practice_row_yours(), attempt.move, move), gameRow, ...bestRows],
    sentence: comparisonSentence(
      attempt.verdict.pass,
      versus(move, original),
      bestMove === null ? null : versus(best, move),
    ),
  };
}

/**
 * The answer's verdict, first and largest, over the moves it rates (`practiceComparison`, of the
 * last try). No verdict when no comparison reads true: the headline above the board already says
 * how the answer went, and the verdict would only repeat it. Null with no try to compare.
 */
export function practiceVerdict(
  fen: string,
  step: Extract<PracticeStep, { kind: "reveal" }>,
  played: string,
  better: string | null,
): { verdict: string | null; rows: ComparisonRow[] } | null {
  const final = step.attempts.at(-1);
  if (!final) return null;
  const { sentence, rows } = practiceComparison(fen, final, played, better);
  return { verdict: sentence, rows };
}

/**
 * The sentence for a player's move that is neither the best move nor the move played. `toBest`
 * is null when there is no better move to compare with.
 */
function comparisonSentence(pass: boolean, vsGame: Versus, toBest: Versus | null): string | null {
  // How far short of the best: 0 when level with it (or rated above it), null when not in pawns
  // or when there is no best move.
  const gap = toBest === null ? null : toBest.by === "better" ? toBest.pawns : 0;
  const gain = vsGame.pawns;
  if (vsGame.by === "worse" && pass) {
    if (gap === null) return null;
    return gap === 0 ? m.practice_compare_level() : m.practice_compare_short({ count: gap });
  }
  if (vsGame.by === "same") {
    if (gap === null) return m.practice_compare_same();
    return gap === 0 ? m.practice_compare_same_level() : m.practice_compare_same_short({ count: gap });
  }
  if (vsGame.by === "better") {
    if (gain === null) return m.practice_compare_better_clearly();
    if (gap === null) return m.practice_compare_better({ count: gain });
    return gap === 0
      ? m.practice_compare_better_level({ count: gain })
      : m.practice_compare_better_short({ gain, gap });
  }
  if (gain === null) return m.practice_compare_worse_clearly();
  // Level with the best yet worse than the move played is the engine's noise: say only the worse.
  if (gap === null || gap === 0) return m.practice_compare_worse({ count: gain });
  return m.practice_compare_worse_short({ gain, gap });
}
