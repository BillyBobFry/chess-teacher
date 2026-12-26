/** What the home page leads with, and what it says of the player's focus. */

import type { PrincipleGameCount, ProgressResponse } from "@chess-teacher/contract";
import type { Locale } from "@chess-teacher/lesson-text";
import type { UseQueryResult } from "@tanstack/react-query";
import { knownPrinciples, type KnownPrinciple } from "./principles.ts";
import { LESSONS_CHART_GAMES, lessonsChange } from "./trend.ts";

export type HomeState =
  | { kind: "resume" }
  | { kind: "practice"; due: number }
  | { kind: "new" }
  /** The game in progress didn't load, so nothing is offered that might resign one unasked (UX-15). */
  | { kind: "unknown" };

/** The page's one primary action: the game in progress, else positions due, else a new game. */
export function homeState({
  game,
  due,
}: {
  game: "inProgress" | "none" | "unknown";
  due: number;
}): HomeState {
  if (game === "unknown") return { kind: "unknown" };
  if (game === "inProgress") return { kind: "resume" };
  return due > 0 ? { kind: "practice", due } : { kind: "new" };
}

/** Finished games Home lists. */
export const RECENT_GAMES = 3;

/** Lessons on one principle before it is a focus on Home: once isn't a habit. */
const FOCUS_MIN_LESSONS = 2;

/** The progress page's focus, once it has come up more than once; null until then. */
export function focusOf(progress: ProgressResponse, locale: Locale): KnownPrinciple | null {
  const focus = knownPrinciples(progress.principles, locale)[0];
  return focus && focus.progress.lessons >= FOCUS_MIN_LESSONS ? focus : null;
}

/**
 * Whether a principle comes up less or more often than it did, as its own page's sentence
 * compares its games (oldest first); null when there are too few to say.
 */
export function focusTrend(
  perGame: readonly Pick<PrincipleGameCount, "count">[],
): "less" | "more" | "same" | null {
  const change = lessonsChange(perGame.slice(-LESSONS_CHART_GAMES).map((g) => g.count));
  if (change.kind === "total") return null;
  if (change.now === change.before) return "same";
  return change.now < change.before ? "less" : "more";
}

/** What Home reads of a query. */
type Request = Pick<UseQueryResult, "data" | "isError" | "isFetchedAfterMount">;

/**
 * Failed on this visit, and not answered since. Asked for again it still counts, so the page keeps
 * what it shows, and the Try again pressed, until the answer comes: the query itself is then back to
 * loading. A failure the cache kept from an earlier visit doesn't: the page is asking afresh, and
 * waits for the answer as on a first visit.
 */
export const hasFailed = (q: Request) => q.isFetchedAfterMount && (q.isError || q.data === undefined);
/** Answered, or not going to be. */
export const settled = (q: Request) => q.data !== undefined || hasFailed(q);
