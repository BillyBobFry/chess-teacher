import {
  lessonIndex,
  lessonsOnLine,
  lineOf,
  plyOf,
  whereLinesPart,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";

/** A lesson on the line the replay shows, with the steps its marks go on. */
export interface ReplayLesson {
  lesson: Lesson;
  /** The step its mistake is played from: the moves before it. */
  at: number;
  /**
   * The step after the move that punished the mistake (a missed chance: after which the chance
   * was gone), or null if nothing did on this line: the lesson expired, was fixed, is still
   * pending, or this line left the moves it was punished on.
   */
  punished: number | null;
}

/** The lessons on `line` (`lessonsOnLine`), each with where it was played and punished. */
export function replayLessons(state: SessionState, line: number): ReplayLesson[] {
  const shown = lineOf(state, line).moves;
  const start = plyOf(state.startFen);
  return lessonsOnLine(state, line).map((lesson) => {
    const at = lessonIndex(state, lesson);
    if (lesson.status !== "triggered" || lesson.resolvedPly === null) return { lesson, at, punished: null };
    const punished = lesson.resolvedPly - start;
    // The graph's reading so far: whichever line it was punished on.
    return { lesson, at, punished: whereLinesPart(shown, shown) >= punished ? punished : null };
  });
}
