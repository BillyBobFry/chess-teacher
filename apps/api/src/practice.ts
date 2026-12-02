/**
 * Practice positions (docs/lesson-core-design.md §4.6): the lessons of the finished games among
 * the user's recent ones, each the position before a mistake. A game still being played is left out,
 * so practice never shows a lesson before its game does.
 */

import type { PracticeItem } from "@chess-teacher/contract";
import {
  isPractisable,
  practiceHistory,
  reviewLessons,
  upgradeSession,
  type Lesson,
  type SavedSessionState,
} from "@chess-teacher/core";
import type { games } from "./db/schema.ts";
import { principleOf, savedLessons } from "./progress.ts";

type GameRow = typeof games.$inferSelect;

export interface Practisable {
  gameId: string;
  lesson: Lesson;
  history: PracticeItem["history"];
  /** What it teaches, so a session can mix principles (core's `practiceBatch`). */
  principle: string;
}

/** The positions `rows` (the user's games, newest first) give to practise, in the review's order. */
export function practisableOf(rows: GameRow[]): Practisable[] {
  return rows
    .filter((row) => row.finished && reviewLessons({ lessons: savedLessons(row) }).length > 0)
    .flatMap((row) => {
      const state = upgradeSession(row.state as SavedSessionState);
      return reviewLessons(state)
        .filter(isPractisable)
        .map((lesson) => {
          const principle = principleOf(lesson);
          return {
            gameId: row.id,
            lesson,
            history: practiceHistory(state, lesson),
            // A lesson with no principle this version knows is grouped by how it was found.
            principle: principle ? `${principle.source}:${principle.id}` : lesson.source,
          };
        });
    });
}
