/**
 * Think time: a new-game choice that holds the player's move until a few seconds after their
 * turn started, so they take the time to look before they move. Only this device's game loop
 * knows it; the core and the saved game never do, so a move held when the page closes is gone.
 * Times are the clock's (milliseconds), compared, never counted in ticks, so a background tab
 * whose timers run late never makes the wait shorter.
 */

import {
  Game,
  gameOf,
  inBook,
  isUserTurn,
  leftBook,
  type Candidate,
  type OpeningBook,
  type SessionState,
} from "@chess-teacher/core";
import { betterMoveOf } from "../lib/practice.ts";

/** The think times offered, in seconds; 0 is none. */
export const THINK_TIMES = [0, 5, 10, 20, 30] as const;

export type ThinkTime = (typeof THINK_TIMES)[number];

export const isThinkTime = (value: unknown): value is ThinkTime => THINK_TIMES.some((t) => t === value);

/** Whether the player has made a move of their own: an opening's line chose its moves, not them. */
export function hasUserMoved(
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "openingChoice">,
): boolean {
  const userFirst = new Game(s.startFen).turn === s.userColour;
  for (let i = s.openingChoice?.plies ?? 0; i < s.moves.length; i++) {
    if ((i % 2 === 0) === userFirst) return true;
  }
  return false;
}

/**
 * Whether the game is still in the opening `book` (null while it loads, or when it failed to): the
 * position on the board is on a line of the opening table, and the game has not left the book on
 * the way there (`leftBook`), so a transposition back into it doesn't count. Book moves are known,
 * so there is nothing to stop and look for yet.
 */
export const inOpening = (book: OpeningBook | null, s: Pick<SessionState, "startFen" | "moves">): boolean =>
  !!book && inBook(book, s.startFen, gameOf(s).fen) && !leftBook(book, s.startFen, s.moves);

/**
 * Whether the position on the board leaves one legal move: out of check, a recapture or anything
 * else, there is nothing to choose between, so nothing to stop and look for.
 */
export const hasOnlyMove = (s: Pick<SessionState, "startFen" | "moves">): boolean =>
  gameOf(s).chess.moves().length === 1;

/**
 * Whether `uci` is the better move a lesson the player was shown set beside their mistake, played
 * where they made it: they went back to it, or undo or redo brought them there. Any lesson
 * counts, as going back to it more than once leaves one lesson for each time, but not a deferred
 * one, which waits for the review and was never shown during play.
 */
export function isLessonFix(s: Pick<SessionState, "lessons">, fen: string, uci: string): boolean {
  return s.lessons.some(
    (l) => l.status === "triggered" && !l.deferred && l.fenBefore === fen && betterMoveOf(l) === uci,
  );
}

/**
 * When the move `uci`, made in a turn that started at `turnStart`, may play, or null when it plays
 * at once whenever it's made: with no think time, for the player's first move, which has nothing
 * before it to have missed, for a move made while the game is in the opening `book` (`inOpening`),
 * the move that leaves it too, for the only legal move (`hasOnlyMove`), and for a lesson's better
 * move where the lesson was (`isLessonFix`), which the player has already been shown.
 */
export function playsAt(
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "openingChoice" | "lessons">,
  uci: string,
  thinkTime: ThinkTime,
  turnStart: number,
  book: OpeningBook | null,
): number | null {
  if (
    thinkTime === 0 ||
    !hasUserMoved(s) ||
    inOpening(book, s) ||
    hasOnlyMove(s) ||
    isLessonFix(s, gameOf(s).fen, uci)
  )
    return null;
  return turnStart + thinkTime * 1000;
}

/** The whole seconds until `at`, counting a part second as one, so 0 only once it has come. */
export const secondsLeft = (at: number, now: number): number => Math.max(0, Math.ceil((at - now) / 1000));

/**
 * The player's score (centipawns, from their side) at or above which they are clearly winning, and
 * may stop the wait for the rest of the game: the wait is for looking before a move matters, and
 * by then the game is all but won. A mate for them is far above it.
 */
export const SKIP_OFFER_CP = 500;

/**
 * The score below which a stopped wait comes back: well under `SKIP_OFFER_CP`, so a lead that
 * wavers round it doesn't turn the wait on and off from one move to the next.
 */
export const REENABLE_CP = 300;

/**
 * Whether this game's wait is in force (`waiting`), may be stopped (`offered`), or was stopped
 * (`skipped`). Only this device's game loop knows it, for the game on the board: never saved.
 */
export type WaitSkip = "waiting" | "offered" | "skipped";

/**
 * The wait's state once the player's turn has been analysed, from their score there (null when
 * the engine gave none, which neither offers the stop nor brings the wait back).
 */
export function nextWaitSkip(skip: WaitSkip, scoreCp: number | null): WaitSkip {
  if (skip === "skipped") return scoreCp !== null && scoreCp < REENABLE_CP ? "waiting" : "skipped";
  return scoreCp !== null && scoreCp >= SKIP_OFFER_CP ? "offered" : "waiting";
}

/**
 * Whether stopping the wait is offered: only when a later move would wait, so not before the first,
 * while the game is in the opening `book` or when the player has only one legal move.
 */
export const offersSkip = (
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "openingChoice">,
  thinkTime: ThinkTime,
  skip: WaitSkip,
  book: OpeningBook | null,
): boolean =>
  thinkTime > 0 && skip === "offered" && hasUserMoved(s) && !inOpening(book, s) && !hasOnlyMove(s);

/** The engine's moves in the position on the board, once it is the player's turn and analysed. */
export function turnAnalysis(s: SessionState): Candidate[] | null {
  return isUserTurn(s) && s.analysis?.fen === gameOf(s).fen ? s.analysis.candidates : null;
}
