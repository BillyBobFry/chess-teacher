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
import type { GameRow } from "./db/schema.ts";
import { principleOf, savedLessons } from "./progress.ts";

export interface Practisable {
  gameId: string;
  lesson: Lesson;
  history: PracticeItem["history"];
  /** What it teaches, so a session can mix principles (core's `practiceBatch`). */
  principle: string;
}

/**
 * Whether a lesson is a rule's the player turned off. It stays in its game and in progress, and
 * is practised again once the rule is on: hidden, never graded as if the rule had gone.
 */
const turnedOff = (lesson: Lesson, disabledRules: readonly string[]): boolean =>
  lesson.source === "rule" && disabledRules.includes(lesson.rule);

/**
 * The positions `rows` (the user's games, newest first) give to practise, in the review's order,
 * but those of the rules the player has turned off now (`disabledRules`).
 */
export function practisableOf(rows: GameRow[], disabledRules: readonly string[]): Practisable[] {
  return rows
    .filter((row) => row.finished && reviewLessons({ lessons: savedLessons(row) }).length > 0)
    .flatMap((row) => {
      const state = upgradeSession(row.state as SavedSessionState);
      return reviewLessons(state)
        .filter((lesson) => isPractisable(lesson) && !turnedOff(lesson, disabledRules))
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
