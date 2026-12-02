import type { FiredRule, PracticeResult, PracticeVerdict } from "@chess-teacher/core";
import { balanceText } from "./balance.ts";
import { lineMoves } from "./moves.ts";

/** One answer to a practice position, as the engine and the rules judged it. */
export interface Attempt {
  move: string;
  verdict: PracticeVerdict;
  /** The engine's expected reply to it (a prediction), for explaining a miss. */
  reply: string | null;
  /** The lesson's rule as it fired on it, for explaining a miss. */
  fired: FiredRule | null;
  /** The engine's scores, from the player's side, of the answer and of the move played. */
  scores: { move: number; original: number };
}

/**
 * Where a practice position stands: waiting for an answer, checking one, showing a miss on the
 * board until the player asks to try again, or showing the answer.
 */
export type PracticeStep =
  | { kind: "answer"; misses: Attempt[] }
  | { kind: "checking"; move: string; misses: Attempt[] }
  | { kind: "retry"; misses: Attempt[] }
  | { kind: "reveal"; attempts: Attempt[]; result: PracticeResult };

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
export type MissWording = "same_move" | "worse" | "short" | "rule_text" | "same_idea";

/**
 * How to put a miss. A rule's own words about the move name the principle, so they wait for the
 * answer; until then the miss only says it breaks the same idea as the move played.
 */
export function missWording(attempt: Attempt, revealed: boolean): MissWording | null {
  if (attempt.verdict.pass) return null;
  if (attempt.verdict.why !== "rule") return attempt.verdict.why;
  if (!attempt.fired) return "worse";
  return revealed ? "rule_text" : "same_idea";
}

/** A UCI move from `fen` as the board writes it: chess.js's, with a lowercase promotion. */
const boardUci = (fen: string, uci: string) => lineMoves(fen, [uci.toLowerCase()])[0]?.lan;

/** How a found move is put: the lesson's better move itself, or another that also does. */
export const passWording = (fen: string, attempt: Attempt, bestMove: string): "best" | "better" =>
  boardUci(fen, attempt.move) === boardUci(fen, bestMove) ? "best" : "better";

/** How the answer compares with the move played, as the two ratings read. */
export type Compared = "better" | "same" | "worse";

/**
 * The engine's ratings to show for an answer: its own, and once the answer is shown, the move
 * played's and how the two compare. Before the answer the move played isn't rated, so its
 * rating can't hint at what it was, and an answer that is the move played isn't rated at all.
 * `compared` is null when there is nothing to compare, or no comparison that reads true.
 */
export function practiceRatings(
  attempt: Attempt,
  played: string,
  revealed: boolean,
): { move: number; original: number | null; compared: Compared | null } | null {
  const { move, original } = attempt.scores;
  // Raw UCI on purpose: it matches how core judges `same_move`, so a move core calls the move
  // played is the one left unrated here.
  if (!revealed) return attempt.move === played ? null : { move, original: null, compared: null };
  // Two ratings that read the same are the same to the player, whatever the centipawns say.
  const read: Compared =
    balanceText(move) === balanceText(original) ? "same" : move > original ? "better" : "worse";
  // A rule's lesson passes a little below the move played. Calling that found move worse would
  // contradict the verdict, and calling it the same would contradict the two ratings, so say nothing.
  const compared = attempt.verdict.pass && read === "worse" ? null : read;
  return { move, original, compared };
}
