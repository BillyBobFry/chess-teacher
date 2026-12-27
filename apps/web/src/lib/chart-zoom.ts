/** How the charts of games zoom: how many of the latest games a page loads, a step at a time. */

import { PROGRESS_GAMES, PROGRESS_GAMES_STEPS, type ProgressGames } from "@chess-teacher/contract";

/** In to fewer games, or out to more. */
export type Zoom = "in" | "out";

/** The zoom a press or a gesture each way leads to; null where there is nowhere further to go. */
export type ZoomSteps = Record<Zoom, ProgressGames | null>;

/**
 * Where a page showing its latest `games` can zoom to. `loaded` is how many came, null while they
 * are on their way: fewer than asked for means the player has no more, so there is no way out, and
 * a step in that would still show every one of them is passed over. As many as asked for may be
 * all of them or not, so the way out is open.
 */
export function zoomSteps(games: ProgressGames, loaded: number | null): ZoomSteps {
  const shown = Math.min(games, loaded ?? games);
  return {
    in: PROGRESS_GAMES_STEPS.filter((step) => step < shown).at(-1) ?? null,
    out: shown < games ? null : (PROGRESS_GAMES_STEPS.find((step) => step > games) ?? null),
  };
}

/** The zoom a page's query string names (`?games=100`), or the usual one when it names no step. */
export function windowOf(search: string): ProgressGames {
  const games = new URLSearchParams(search).get("games");
  return PROGRESS_GAMES_STEPS.find((step) => String(step) === games) ?? PROGRESS_GAMES;
}

/** The query string that names a zoom, for the page and the API alike: none for the usual one. */
export const gamesSearch = (games: ProgressGames): string =>
  games === PROGRESS_GAMES ? "" : `?games=${games}`;

/** How much further apart two fingers move for a step in; as much closer for a step out. */
const PINCH_STEP = 1.25;

/**
 * The step a pinch makes once the fingers, `from` apart when it was last measured, are `now`
 * apart; null until they have moved a quarter. `from` is then where the next step is measured from.
 */
export function pinchStep(from: number, now: number): { zoom: Zoom; from: number } | null {
  if (from <= 0) return null;
  if (now >= from * PINCH_STEP) return { zoom: "in", from: from * PINCH_STEP };
  if (now <= from / PINCH_STEP) return { zoom: "out", from: from / PINCH_STEP };
  return null;
}

/** Pixels of ctrl+wheel for a step: under one notch of a mouse wheel, several moves of a trackpad's. */
const WHEEL_STEP = 25;

/** The step a ctrl+wheel move of `delta` pixels makes, after `total` pixels that haven't made one yet. */
export function wheelStep(total: number, delta: number): { zoom: Zoom | null; total: number } {
  const sum = total * delta < 0 ? delta : total + delta;
  if (Math.abs(sum) < WHEEL_STEP) return { zoom: null, total: sum };
  return { zoom: sum < 0 ? "in" : "out", total: 0 };
}
