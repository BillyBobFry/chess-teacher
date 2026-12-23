/**
 * The numbers behind the progress page's chart of points lost per move and a principle's chart of
 * lessons per game: what their sentences say, and where their marks go.
 */

import { PROGRESS_GAMES } from "@chess-teacher/contract";

/** Games with a score before the progress page draws a trend. */
export const TREND_MIN_GAMES = 3;
/** Games in each half of the comparison, and in the rolling average. */
export const TREND_WINDOW = 10;
/** A principle's chart shows this many games at most, the most recent: all the server counts. */
export const LESSONS_CHART_GAMES = PROGRESS_GAMES;
/** Games before a principle's sentence compares the older half with the newer. */
const LESSONS_CHANGE_MIN_GAMES = 8;
/** Intervals on a value axis at most, so its labels stay a few round numbers. */
const MAX_INTERVALS = 5;

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
/** To one decimal, as the sentences show it, so the difference they state adds up. */
const tenths = (value: number) => Math.round(value * 10) / 10;

export type LossHeadline =
  /** Too few games for a trend: `needed` more. */
  | { kind: "empty"; needed: number; games: number }
  | { kind: "average"; average: number; games: number }
  /** The last 10 games against the 10 before. Lower is better. */
  | { kind: "compare"; recent: number; before: number; change: "better" | "worse" | "same"; by: number };

/** What the progress page's headline says about the points lost per move in each game, oldest first. */
export function lossHeadline(losses: readonly number[]): LossHeadline {
  const games = losses.length;
  if (games < TREND_MIN_GAMES) return { kind: "empty", needed: TREND_MIN_GAMES - games, games };
  if (games < 2 * TREND_WINDOW) return { kind: "average", average: tenths(mean(losses)), games };
  const recent = tenths(mean(losses.slice(-TREND_WINDOW)));
  const before = tenths(mean(losses.slice(-2 * TREND_WINDOW, -TREND_WINDOW)));
  // From the rounded figures, so "better by" is the difference of the two numbers shown.
  const by = tenths(Math.abs(before - recent));
  const change = by < 0.1 ? "same" : recent < before ? "better" : "worse";
  return { kind: "compare", recent, before, change, by };
}

/**
 * The mean of each value and the `window - 1` before it, or null until there are `window` of
 * them: a shorter average at the start would swing on a game or two.
 */
export function rollingAverage(values: readonly number[], window: number): (number | null)[] {
  return values.map((_, i) => (i + 1 < window ? null : mean(values.slice(i + 1 - window, i + 1))));
}

/**
 * Where the picked game is among the games shown, by its id: a refetch can drop the oldest and
 * add a newer one, so a position would point at another game. The latest until one is picked,
 * or once the picked one is no longer shown.
 */
export function pickedIndex(ids: readonly string[], pickedId: string | null): number {
  const index = pickedId === null ? -1 : ids.indexOf(pickedId);
  return index === -1 ? ids.length - 1 : index;
}

/** Round steps between ticks, smallest first: 0.5, 1, 2, 5, 10, 20, 50... */
function* steps(integers: boolean) {
  if (!integers) yield 0.5;
  for (let scale = 1; ; scale *= 10) for (const s of [1, 2, 5]) yield s * scale;
}

/**
 * A value axis from 0 to the round tick above `highest`, so the highest mark never touches the
 * top, in a few round steps; whole numbers only when `integers` (a count).
 */
export function axisScale(highest: number, integers: boolean): { max: number; ticks: number[] } {
  for (const step of steps(integers)) {
    const intervals = Math.floor(highest / step) + 1;
    if (intervals <= MAX_INTERVALS) {
      const ticks = Array.from({ length: intervals + 1 }, (_, i) => i * step);
      return { max: intervals * step, ticks };
    }
  }
  // The steps never end, so the loop always returns.
  throw new Error("unreachable");
}

export type LessonsChange =
  { kind: "change"; before: number; now: number } | { kind: "total"; lessons: number; games: number };

/**
 * What a principle's chart says about its lessons in each game, oldest first: the average of the
 * older half against the newer half, once there are enough games for that to mean something.
 */
export function lessonsChange(counts: readonly number[]): LessonsChange {
  const games = counts.length;
  if (games < LESSONS_CHANGE_MIN_GAMES)
    return { kind: "total", lessons: counts.reduce((a, b) => a + b, 0), games };
  // An odd count leaves the middle game out, so the halves weigh the same.
  const half = Math.floor(games / 2);
  return {
    kind: "change",
    before: tenths(mean(counts.slice(0, half))),
    now: tenths(mean(counts.slice(-half))),
  };
}
