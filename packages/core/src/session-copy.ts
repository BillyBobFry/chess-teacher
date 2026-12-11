/**
 * Copying a session and reading its current line: shared by `session.ts` and `going-back.ts`,
 * and not part of the core's public API (`index.ts` does not re-export this file).
 */

import type { Branch, SessionState } from "./session.ts";

// JSON round-trip: works on every platform, and keeps the state honest about being serialisable.
export const clone = (s: SessionState): SessionState => JSON.parse(JSON.stringify(s)) as SessionState;

/** The line being played, as a branch holds it. */
export function currentLine(s: SessionState): Branch {
  return {
    id: s.line,
    moves: s.moves,
    scores: s.scores,
    mateLines: s.mateLines,
    modes: s.modes,
    bestLines: s.bestLines,
  };
}
