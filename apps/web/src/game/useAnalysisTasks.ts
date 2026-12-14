import { useEffect, useMemo, useReducer } from "react";
import { taskRunner, tasksAfter, type AnalysisTasks, type TaskEvent } from "../lib/analysis-tasks.ts";

/**
 * The review's searches on the device of one kind, by row (`taskRunner`), in this page's state
 * only: worked out again each time the review opens, never saved. Leaving the page stops them.
 */
export function useAnalysisTasks<T>() {
  const [tasks, dispatch] = useReducer(
    (state: AnalysisTasks<T>, event: TaskEvent<T>) => tasksAfter(state, event),
    new Map<string, never>(),
  );
  const runner = useMemo(() => taskRunner<T>(dispatch), []);
  useEffect(() => () => runner.stopAll(), [runner]);
  return { tasks, start: runner.start, stop: runner.stop };
}
