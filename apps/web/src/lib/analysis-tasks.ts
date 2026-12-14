import {
  Game,
  checkMove,
  differenceShows,
  extendLine,
  type Colour,
  type Engine,
  type MoveVerdict,
} from "@chess-teacher/core";

/**
 * The review's searches on the device (architecture §5.4, stage 2), each for one row of the
 * list of the player's moves, by its key: checking a candidate, or extending a comparison's
 * lines. Kept for the review page only, never saved. A row with no task has none running and
 * none done: a candidate not checked, lines not extended.
 */
export type AnalysisTask<T> =
  /** `run` tells this search from one stopped before it; `progress` is how far it has got. */
  { status: "running"; run: number; progress: number } | { status: "failed" } | { status: "done"; result: T };

export type AnalysisTasks<T> = ReadonlyMap<string, AnalysisTask<T>>;

export type TaskEvent<T> =
  | { type: "start"; key: string; run: number }
  | { type: "progress"; key: string; run: number; progress: number }
  | { type: "done"; key: string; run: number; result: T }
  | { type: "fail"; key: string; run: number }
  /** The player stopped it: the row is as it was before it started. */
  | { type: "stop"; key: string };

/** The tasks after `event`. What a search stopped or started again says once it ends is ignored. */
export function tasksAfter<T>(tasks: AnalysisTasks<T>, event: TaskEvent<T>): AnalysisTasks<T> {
  const next = new Map(tasks);
  if (event.type === "start") {
    next.set(event.key, { status: "running", run: event.run, progress: 0 });
    return next;
  }
  if (event.type === "stop") {
    if (tasks.get(event.key)?.status !== "running") return tasks;
    next.delete(event.key);
    return next;
  }
  const task = tasks.get(event.key);
  if (task?.status !== "running" || task.run !== event.run) return tasks;
  if (event.type === "progress") next.set(event.key, { ...task, progress: event.progress });
  else if (event.type === "done") next.set(event.key, { status: "done", result: event.result });
  else next.set(event.key, { status: "failed" });
  return next;
}

/** What a task's work hears and asks: how far it has got, and whether it was stopped. */
export interface TaskRun {
  progress: (progress: number) => void;
  stopped: () => boolean;
}

/**
 * Runs tasks, telling `dispatch` where each is. Stopping one, or starting it again, leaves the
 * search already asked for to finish in the engine (it can't be interrupted), and ignores its
 * result; work that searches more than once asks `stopped` before each search.
 */
export function taskRunner<T>(dispatch: (event: TaskEvent<T>) => void) {
  const current = new Map<string, number>();
  let runs = 0;
  return {
    /** Runs `work` for `key`; `onDone` hears its result, unless it was stopped first. */
    async start(key: string, work: (run: TaskRun) => Promise<T>, onDone: (result: T) => void): Promise<void> {
      const run = ++runs;
      current.set(key, run);
      const live = () => current.get(key) === run;
      dispatch({ type: "start", key, run });
      try {
        const result = await work({
          progress: (progress) => {
            if (live()) dispatch({ type: "progress", key, run, progress });
          },
          stopped: () => !live(),
        });
        if (!live()) return;
        current.delete(key);
        dispatch({ type: "done", key, run, result });
        onDone(result);
      } catch (err) {
        if (!live()) return;
        current.delete(key);
        console.error("The engine's search on this device failed", err);
        dispatch({ type: "fail", key, run });
      }
    },
    stop(key: string): void {
      current.delete(key);
      dispatch({ type: "stop", key });
    },
    /** Leaving the page stops every task (UX-109). */
    stopAll(): void {
      current.clear();
    },
  };
}

/** The device's analyst, at the depth it uses everywhere (`getAnalyst`). */
export type Analyst = () => Promise<{ engine: Engine; depth: number }>;

/**
 * Checking a candidate: one search in the position its move was played from, as the game's own
 * search before a move (`multipv`, the game's `analysisMultipv`), against the score the save has
 * after it (`checkMove`).
 */
export const checkWork =
  (analyst: Analyst, multipv: number, move: Parameters<typeof checkMove>[2]) =>
  async (): Promise<MoveVerdict> => {
    const { engine, depth } = await analyst();
    return checkMove(engine, { depth, multipv }, move);
  };

/**
 * Whether a finished check opens its move's comparison, as pressing a costly move's row does:
 * only if it found the move costly and the board still shows the line it was checked on
 * (`checkedOn`), as a comparison on another line would close what is open there for a move
 * that isn't on the board.
 */
export const opensWhenChecked = (verdict: MoveVerdict, checkedOn: number, onBoard: number): boolean =>
  verdict.kind === "costly" && checkedOn === onBoard;

/** Extending an engine's line from its end (`extendLine`), its progress in plies added. */
export const extendWork =
  (analyst: Analyst, from: { fenBefore: string; line: readonly string[] }) =>
  async (run: TaskRun): Promise<string[]> => {
    const { engine, depth } = await analyst();
    return extendLine(engine, depth, from, run);
  };

/**
 * Whether a comparison offers to extend its lines: the engine's line ends before the difference
 * shows on the board (`differenceShows`), and not because the game ended there.
 */
export function canExtend(
  fenBefore: string,
  userColour: Colour,
  better: string[],
  played: string[],
): boolean {
  return !new Game(fenBefore, better).isGameOver() && !differenceShows(fenBefore, userColour, better, played);
}
