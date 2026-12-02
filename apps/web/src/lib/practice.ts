import type { FiredRule, PracticeResult, PracticeVerdict } from "@chess-teacher/core";

/** One answer to a practice position, as the engine and the rules judged it. */
export interface Attempt {
  move: string;
  verdict: PracticeVerdict;
  /** The engine's expected reply to it (a prediction), for explaining a miss. */
  reply: string | null;
  /** The lesson's rule as it fired on it, for explaining a miss. */
  fired: FiredRule | null;
}

/** Where a practice position stands: waiting for an answer, checking one, or showing the answer. */
export type PracticeStep =
  | { kind: "answer"; misses: Attempt[] }
  | { kind: "checking"; move: string; misses: Attempt[] }
  | { kind: "reveal"; attempts: Attempt[]; result: PracticeResult };

/** Answers a position allows: the first, and one more after a miss. */
const TRIES = 2;

/** What follows an answer: the answer shown, or after a first miss, one more try. */
export function afterAttempt(misses: Attempt[], attempt: Attempt): PracticeStep {
  const attempts = [...misses, attempt];
  if (attempt.verdict.pass)
    return { kind: "reveal", attempts, result: misses.length === 0 ? "first_try" : "second_try" };
  if (attempts.length < TRIES) return { kind: "answer", misses: attempts };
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
