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
import type { Move } from "chess.js";
import type { BoardArrow } from "../components/Board.tsx";
import { m } from "../paraglide/messages.js";
import { playableMoves } from "./moves.ts";
import { betterMoveOf } from "./practice.ts";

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
 * The moves the replay's board draws at `step`, where `next` is the move about to be played: when it
 * is a lesson's mistake, that move, and the better move the lesson presents (`betterMoveOf`).
 * Lessons can share a move, so the better move is the first one's that has one to draw: it must be
 * playable on this board, as saved moves aren't checked, and on other squares than the move played
 * (another promotion isn't), or the two arrows would be one on top of the other.
 */
function drawnMoves(
  lessons: ReplayLesson[],
  step: number,
  next: Move | undefined,
): { yours: Move; better: Move | undefined } | null {
  const here = lessons.filter(({ at }) => at === step);
  if (!next || here.length === 0) return null;
  const better = here
    .flatMap(({ lesson }) => betterMoveOf(lesson) ?? [])
    .flatMap((uci) => playableMoves(next.before, [uci]))
    .find((mv) => mv.from !== next.from || mv.to !== next.to);
  return { yours: next, better };
}

/** The arrows on the replay's board at `step`, just before `next` is played (`drawnMoves`). */
export function replayArrows(lessons: ReplayLesson[], step: number, next: Move | undefined): BoardArrow[] {
  const drawn = drawnMoves(lessons, step, next);
  if (!drawn) return [];
  const { yours, better } = drawn;
  const played: BoardArrow = { from: yours.from, to: yours.to, kind: "yours" };
  return better ? [played, { from: better.from, to: better.to, kind: "better" }] : [played];
}

/**
 * The caption of `replayArrows`, null when there are none. It names each arrow's move, so they can
 * be told apart without their colours (UX-101). No move numbers: both are the move about to be
 * played, which the lesson's note above numbers, and the caption has one line.
 */
export function replayArrowsCaption(
  lessons: ReplayLesson[],
  step: number,
  next: Move | undefined,
): string | null {
  const drawn = drawnMoves(lessons, step, next);
  if (!drawn) return null;
  const { yours, better } = drawn;
  return better
    ? m.replay_arrows_both({ played: yours.san, better: better.san })
    : m.replay_arrows_played({ played: yours.san });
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
