/**
 * Think time: a new-game choice that holds the player's move until a few seconds after their
 * turn started, so they take the time to look before they move. Only this device's game loop
 * knows it; the core and the saved game never do, so a move held when the page closes is gone.
 * Times are the clock's (milliseconds), compared, never counted in ticks, so a background tab
 * whose timers run late never makes the wait shorter.
 */

import { Game, type SessionState } from "@chess-teacher/core";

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
 * When a move made in a turn that started at `turnStart` may play, or null when it plays at once
 * whenever it's made: with no think time, and for the player's first move, which has nothing
 * before it to have missed.
 */
export function playsAt(
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "openingChoice">,
  thinkTime: ThinkTime,
  turnStart: number,
): number | null {
  if (thinkTime === 0 || !hasUserMoved(s)) return null;
  return turnStart + thinkTime * 1000;
}

/** The whole seconds until `at`, counting a part second as one, so 0 only once it has come. */
export const secondsLeft = (at: number, now: number): number => Math.max(0, Math.ceil((at - now) / 1000));
