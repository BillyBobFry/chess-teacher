import {
  lessonIndex,
  levelledMoves,
  lineOf,
  whereLinesPart,
  type Lesson,
  type SessionState,
} from "@chess-teacher/core";
import type { Move } from "chess.js";
import { useCallback, useMemo, useState } from "react";
import { lineMoves } from "../lib/moves.ts";
import { namedBookExit, useOpeningBook, type NamedBookExit } from "../lib/openings.ts";
import { replayLessons, type ReplayLesson } from "../lib/replay.ts";
import type { Key } from "../ui/Disclosure.tsx";

export interface Replay {
  /** The line on the board: the game's own (`state.line`) or an earlier try. */
  line: number;
  /** Moves played on the board: 0 is the start position. */
  step: number;
  /** The line's moves, in order. */
  moves: Move[];
  /** The engine's evaluation after each of them, from the player's side; null where unknown. */
  scores: (number | null)[];
  /** The engine's mating line (UCI) from the position after each of them, where it saw one. */
  mateLines: (string[] | null)[];
  /** The line's lessons, each with the steps its mistake was played from and it was punished at. */
  lessons: ReplayLesson[];
  /**
   * The line's moves the opponent played at full strength, by index, with the lesson each was
   * pursuing: null where the save can't tell which.
   */
  levelled: ReadonlyMap<number, Lesson | null>;
  /** Where the line first left the opening book; null if it didn't, or while the book loads. */
  bookExit: NamedBookExit | null;
  /** False after a jump of more than one move, which the board shows without sliding pieces. */
  stepped: boolean;
  /** The lesson open in the review. */
  open: Key | null;
  go: (step: number) => void;
  /** Opens a lesson in the review (null closes it), and puts the board just before its mistake. */
  openLesson: (id: Key | null) => void;
  /**
   * Opens a row of the review that isn't a lesson (a costly move's comparison), in the same
   * group as the lessons, and puts the board just before the move at `index` on this line.
   */
  openMove: (id: Key, index: number) => void;
  /** Leaves an earlier try for the game's own line, where the two part. */
  backToGame: () => void;
  /** Puts the board on the game's own line, just after its move at `index` (a coach's note's). */
  showMove: (index: number) => void;
}

/** Where the board shows a lesson: just before its mistake, on the line it was played on. */
function viewOf(state: SessionState, lesson: Lesson) {
  // A lesson recorded on a line the save no longer has sits on the game's own line.
  const line = state.branches.some((b) => b.id === lesson.line) ? lesson.line : state.line;
  return { line, step: lessonIndex(state, lesson), stepped: false };
}

/**
 * A finished game, move by move, linked with its review: opening a lesson shows its mistake on
 * the board. Starts on the final position, as the game ended, or with `initialLesson` (a link
 * to it) open and on the board.
 */
export function useReplay(state: SessionState, initialLesson: number | null): Replay {
  const [view, setView] = useState(() => {
    const lesson = state.lessons.find((l) => l.id === initialLesson);
    return lesson ? viewOf(state, lesson) : { line: state.line, step: state.moves.length, stepped: false };
  });
  const [open, setOpen] = useState<Key | null>(initialLesson);

  const shown = useMemo(() => lineOf(state, view.line), [state, view.line]);
  const moves = useMemo(() => lineMoves(state.startFen, shown.moves), [state.startFen, shown]);
  const lessons = useMemo(() => replayLessons(state, view.line), [state, view.line]);
  const levelled = useMemo(() => levelledMoves(state, view.line), [state, view.line]);
  const book = useOpeningBook();
  const exit = useMemo(
    () => book && namedBookExit(book, state.startFen, shown.moves),
    [book, state.startFen, shown],
  );

  const go = useCallback(
    (step: number) =>
      setView((v) => {
        const to = Math.max(0, Math.min(step, moves.length));
        return { ...v, step: to, stepped: Math.abs(to - v.step) <= 1 };
      }),
    [moves.length],
  );

  const openLesson = useCallback(
    (id: Key | null) => {
      setOpen(id);
      const lesson = state.lessons.find((l) => l.id === id);
      if (lesson) setView(viewOf(state, lesson));
    },
    [state],
  );

  const openMove = useCallback((id: Key, index: number) => {
    setOpen(id);
    setView((v) => ({ ...v, step: index, stepped: false }));
  }, []);

  const backToGame = useCallback(() => {
    setView((v) => {
      const parts = whereLinesPart(lineOf(state, v.line).moves, state.moves);
      return { line: state.line, step: Math.min(v.step, parts), stepped: false };
    });
  }, [state]);

  const showMove = useCallback(
    (index: number) => setView({ line: state.line, step: index + 1, stepped: false }),
    [state.line],
  );

  return {
    line: view.line,
    step: Math.min(view.step, moves.length),
    moves,
    scores: shown.scores,
    mateLines: shown.mateLines,
    lessons,
    levelled,
    bookExit: exit,
    stepped: view.stepped,
    open,
    go,
    openLesson,
    openMove,
    backToGame,
    showMove,
  };
}
