/**
 * The reveal's "find the cause": the player picks which of their recent moves caused the
 * lesson, before its explanation. The rules live here so every client asks the same way;
 * the reveal is saved with the game, in the contract's `RevealSchema`.
 */

import type { Lesson } from "./lessons.ts";
import { recordFoundCause, userMovesAgo, type SessionState } from "./session.ts";

/** A lesson being shown. Shaped like the contract's `RevealState`, which saves it. */
export interface RevealState {
  lessonId: number;
  step: "find" | "explain";
  /** Wrong guesses so far. */
  attempts: number;
  /** The plies of the moves guessed wrongly, in order. */
  wrong: number[];
}

/** Wrong guesses that end the search on the explanation. */
const CAUSE_GUESSES = 3;

/** The reveal for a lesson as it is shown. */
export function openReveal(state: SessionState, lesson: Lesson): RevealState {
  // Asking "which move caused it?" is pointless when it was the player's last move.
  const obvious = userMovesAgo(state, lesson) === 1;
  return { lessonId: lesson.id, step: obvious ? "explain" : "find", attempts: 0, wrong: [] };
}

/** The player guesses that their move at `ply` was the cause. Null once the search is over. */
export function guessCause(
  state: SessionState,
  reveal: RevealState,
  ply: number,
): { state: SessionState; reveal: RevealState } | null {
  if (reveal.step !== "find") return null;
  const lesson = state.lessons.find((l) => l.id === reveal.lessonId);
  if (!lesson) throw new Error(`No lesson ${reveal.lessonId}`);
  if (ply === lesson.ply) {
    return { state: recordFoundCause(state, lesson.id, true), reveal: { ...reveal, step: "explain" } };
  }
  const attempts = reveal.attempts + 1;
  const next = { ...reveal, attempts, wrong: [...reveal.wrong, ply] };
  if (attempts >= CAUSE_GUESSES) {
    return { state: recordFoundCause(state, lesson.id, false), reveal: { ...next, step: "explain" } };
  }
  return { state, reveal: next };
}

/** The player asks to be shown the cause: the search ends, not found. */
export function showCause(
  state: SessionState,
  reveal: RevealState,
): { state: SessionState; reveal: RevealState } {
  return { state: recordFoundCause(state, reveal.lessonId, false), reveal: { ...reveal, step: "explain" } };
}
