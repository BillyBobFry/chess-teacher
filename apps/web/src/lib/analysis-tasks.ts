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
 * The review's searches on the device (architecture §5.4, stage 2), each for one of the player's
 * moves, by its key (`verdictTaskKey`): checking a candidate, or extending a comparison's lines.
 * Kept for the review page only, never saved. A move with no task has none running and none
 * done: a candidate not checked, lines not extended.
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
  /** The player stopped it: the move is as it was before it started. */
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

/**
 * The tasks running for any move but the one selected (`key`, null at the start): selecting
 * another move stops them, as Stop does, as nothing would show where they are or stop them (UX-109).
 */
export function runningElsewhere<T>(tasks: AnalysisTasks<T>, key: string | null): string[] {
  return [...tasks].flatMap(([at, task]) => (at !== key && task.status === "running" ? [at] : []));
}

/** What a task's work hears and is stopped by: how far it has got, and its search's signal. */
export interface TaskRun {
  progress: (progress: number) => void;
  /** Aborted once the task is stopped, started again or left: its search in the engine stops. */
  signal: AbortSignal;
}

/**
 * Runs tasks, telling `dispatch` where each is. Stopping one, starting it again or leaving the
 * page aborts its signal, which stops its search in the engine, and ignores what it ends with.
 */
export function taskRunner<T>(dispatch: (event: TaskEvent<T>) => void) {
  const current = new Map<string, { run: number; stop: AbortController }>();
  let runs = 0;
  const end = (key: string) => {
    current.get(key)?.stop.abort();
    current.delete(key);
  };
  return {
    /** Runs `work` for `key`; `onDone` hears its result, unless it was stopped first. */
    async start(key: string, work: (run: TaskRun) => Promise<T>, onDone: (result: T) => void): Promise<void> {
      end(key);
      const run = ++runs;
      const stop = new AbortController();
      current.set(key, { run, stop });
      const live = () => current.get(key)?.run === run;
      dispatch({ type: "start", key, run });
      try {
        const result = await work({
          progress: (progress) => {
            if (live()) dispatch({ type: "progress", key, run, progress });
          },
          signal: stop.signal,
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
      end(key);
      dispatch({ type: "stop", key });
    },
    /** Leaving the page stops every task (UX-109). */
    stopAll(): void {
      for (const key of [...current.keys()]) end(key);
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
  async ({ signal }: TaskRun): Promise<MoveVerdict> => {
    const { engine, depth } = await analyst();
    return checkMove(engine, { depth, multipv, signal }, move);
  };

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
