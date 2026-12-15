import {
  lessonIndex,
  lessonsOnLine,
  lineOf,
  plyOf,
  whereLinesPart,
  type Lesson,
  type LessonKind,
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
    // A lesson recorded on a line the save no longer has sits on the game's own line.
    const own = state.branches.find((b) => b.id === lesson.line)?.moves ?? state.moves;
    // Punished on its own line, which this one may have left before then.
    return { lesson, at, punished: whereLinesPart(own, shown) >= punished ? punished : null };
  });
}

/**
 * The move that punished each lesson (a missed chance: after which it was gone), by its index in
 * the line's moves, with the lesson's kind: the move before the step it was punished at.
 */
export function punishingMoves(lessons: ReplayLesson[]): Map<number, LessonKind> {
  return new Map(
    lessons.flatMap(({ lesson, punished }) =>
      punished === null ? [] : [[punished - 1, lesson.kind] as const],
    ),
  );
}

/** A lesson's mark on the graph: on the line at `step`, the position after the move it marks. */
export interface GraphMark {
  key: string;
  kind: LessonKind;
  mark: "mistake" | "punished";
  step: number;
}

/**
 * The graph's marks, the punishing moves' first: a mistake is often punished by the very next
 * move, a step or two along, so the lessons' moves' marks go on top to stay whole.
 */
export function graphMarks(lessons: ReplayLesson[]): GraphMark[] {
  const punished = lessons.flatMap(({ lesson, punished: step }): GraphMark[] =>
    step === null ? [] : [{ key: `${lesson.id}-punished`, kind: lesson.kind, mark: "punished", step }],
  );
  const mistakes = lessons.map(({ lesson, at }): GraphMark => ({
    key: `${lesson.id}-mistake`,
    kind: lesson.kind,
    mark: "mistake",
    step: at + 1,
  }));
  return [...punished, ...mistakes];
}
