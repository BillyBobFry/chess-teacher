import { useCallback, useRef, useState } from "react";
import type { SessionState } from "@chess-teacher/core";

/**
 * The positions redo can go back to, and `setRedoStates` to change them: the state for
 * rendering, and a ref for the callbacks to read between renders.
 */
export function useRedoStack() {
  /** States undo replaced, latest last: redo goes back to them. Not saved. */
  const [redoStates, setRedoStatesState] = useState<SessionState[]>([]);
  const redoRef = useRef<SessionState[]>([]);
  const setRedoStates = useCallback((states: SessionState[]) => {
    redoRef.current = states;
    setRedoStatesState(states);
  }, []);

  return { redoStates, redoRef, setRedoStates };
}
