import type { MoveCandidate, MoveVerdict } from "@chess-teacher/core";
import type { AnalysisTasks } from "./analysis-tasks.ts";

/**
 * The verdict mark on one of the player's moves in the review's move table (UX-120): the
 * engine's own choice, a costly move, or a move of a game saved before best lines that may be
 * costly until it is checked. A silent move and a move not judged have none.
 */
export type VerdictMark = "best" | "costly" | "candidate";

/** A verdict on one of the player's moves, or a candidate that only a check can judge. */
export type ListedVerdict = MoveVerdict | MoveCandidate;

/** The key of the review's searches on the device for the player's move at `index` on `line`. */
export const verdictTaskKey = (line: number, index: number) => `verdict-${line}-${index}`;

/** The verdict shown of a move on `line`: as listed, but a candidate's is its check's once it has one. */
export function shownVerdict(
  listed: ListedVerdict,
  checks: AnalysisTasks<MoveVerdict>,
  line: number,
): ListedVerdict {
  const check = listed.kind === "candidate" ? checks.get(verdictTaskKey(line, listed.index)) : undefined;
  return check?.status === "done" ? check.result : listed;
}

/** Each of the player's moves' shown verdict (`shownVerdict`), by index. */
export function shownVerdicts(
  listed: readonly ListedVerdict[],
  checks: AnalysisTasks<MoveVerdict>,
  line: number,
): ReadonlyMap<number, ListedVerdict> {
  return new Map(listed.map((v) => [v.index, shownVerdict(v, checks, line)]));
}

/**
 * The mark each of the player's moves shows (`shown`), by index: none for a silent move or a move
 * not judged, and none for a lesson's move (`lessons`), which shows its lesson's (UX-118).
 */
export function verdictMarks(
  shown: ReadonlyMap<number, ListedVerdict>,
  lessons: ReadonlySet<number>,
): ReadonlyMap<number, VerdictMark> {
  const marks = new Map<number, VerdictMark>();
  for (const [index, v] of shown)
    if (!lessons.has(index) && (v.kind === "best" || v.kind === "costly" || v.kind === "candidate"))
      marks.set(index, v.kind);
  return marks;
}
