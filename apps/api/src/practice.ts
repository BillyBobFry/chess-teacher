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
import type { GameRow, practiceItems } from "./db/schema.ts";
import { principleOf, savedLessons } from "./progress.ts";

export interface Practisable {
  gameId: string;
  lesson: Lesson;
  history: PracticeItem["history"];
  /**
   * What it teaches, as "source:id" (`principleOf`, as progress counts it), so a session can mix
   * principles (core's `practiceBatch`) or be on one alone.
   */
  principle: string;
}

/**
 * Whether a lesson is one the player turned off: a rule's, or a diagnosed lesson's by the concept
 * it teaches (its own, not the secondary one, nor one a coach's note named). It stays in its game
 * and in progress, and is practised again once it is on: hidden, never graded as if it had gone.
 */
const turnedOff = (lesson: Lesson, disabledLessons: readonly string[]): boolean => {
  switch (lesson.source) {
    case "rule":
      return disabledLessons.includes(lesson.rule);
    case "diagnosis":
      return lesson.concept !== null && disabledLessons.includes(lesson.concept);
    case "features":
      return false;
  }
};

/**
 * The positions `rows` (the user's games, newest first) give to practise, in the review's order,
 * but those of the lessons the player has turned off now (`disabledLessons`).
 */
export function practisableOf(rows: GameRow[], disabledLessons: readonly string[]): Practisable[] {
  return rows
    .filter((row) => row.finished && reviewLessons({ lessons: savedLessons(row) }).length > 0)
    .flatMap((row) => {
      const state = upgradeSession(row.state as SavedSessionState);
      return reviewLessons(state)
        .filter((lesson) => isPractisable(lesson) && !turnedOff(lesson, disabledLessons))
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

/** What the schedule reads of a practice item. */
type ScheduledItem = Pick<
  typeof practiceItems.$inferSelect,
  "id" | "gameId" | "lessonId" | "dueAt" | "attempts"
>;

/** A position with its place in the schedule. */
export type ScheduledPosition = Practisable & {
  /** Its practice item's id, or null while it has none: practice hasn't offered it yet. */
  itemId: string | null;
  dueAt: number;
  attempts: number;
};

/**
 * Where each position is in the player's schedule (`items`, their practice items). One practice
 * hasn't offered yet has no item, and is due at once: `now`, in milliseconds since the epoch.
 */
export function scheduleOf(
  positions: readonly Practisable[],
  items: readonly ScheduledItem[],
  now: number,
): ScheduledPosition[] {
  const byLesson = new Map(items.map((item) => [`${item.gameId}:${item.lessonId}`, item]));
  return positions.map((p) => {
    const item = byLesson.get(`${p.gameId}:${p.lesson.id}`);
    return {
      ...p,
      itemId: item?.id ?? null,
      dueAt: item?.dueAt.getTime() ?? now,
      attempts: item?.attempts ?? 0,
    };
  });
}
