/**
 * Move verdicts (architecture §5.4, UX-115 to UX-121): each of the player's moves on a line,
 * judged against the engine's best move before it, from what every save since version 12 keeps
 * (`bestLines`, `scores`). Derived each time, never saved.
 */

import { winChance } from "./diagnose.ts";
import { turnOf } from "./game.ts";
import type { DiagnosedLesson, FeatureLesson, RuleLesson } from "./lessons.ts";
import type { BestLine, Branch, SessionState } from "./session.ts";

/** Points of winning chances a move must lose to be costly. Not a setting yet (UX-115). */
export const COSTLY_THRESHOLD = 10;

/**
 * A loss of winning chances as the review and a lesson's text say it: whole percentages, and the
 * points between those, so "62% ... 44% ... 18 points" always adds up. A loss of at least
 * COSTLY_THRESHOLD never shows under it: rounding never lowers a number, and moves a number and
 * that number plus 10 alike.
 */
export interface ShownLoss {
  before: number;
  after: number;
  points: number;
}

export function shownLoss(winBefore: number, winAfter: number): ShownLoss {
  const before = Math.round(winBefore);
  const after = Math.round(winAfter);
  return { before, after, points: before - after };
}

export type MoveVerdict =
  /** The engine's own choice: the same move, not one of equal value. */
  | { kind: "best"; index: number }
  /**
   * The move and the engine's best line, and the score after the move, as the save has them: all
   * the comparison needs. `cost` is in points of winning chances, at least COSTLY_THRESHOLD;
   * `shown` is how the review says it.
   */
  | { kind: "costly"; index: number; cost: number; shown: ShownLoss; best: BestLine; score: number }
  /** Under the threshold, or of equal value but not the engine's choice: so small it may be noise. */
  | { kind: "silent"; index: number; cost: number }
  /** The save has no best line or no score for it. */
  | { kind: "notJudged"; index: number };

/**
 * A verdict for each of the player's moves on `line` (`lineOf`), in order, by its index in the
 * line's moves. The moves of an opening the player chose to start from weren't their choices,
 * so they are left out. A line with no best lines at all (saved before version 12) gets none.
 */
export function moveVerdicts(
  s: Pick<SessionState, "startFen" | "userColour" | "openingChoice">,
  line: Pick<Branch, "moves" | "scores" | "bestLines">,
): MoveVerdict[] {
  if (line.bestLines.every((b) => b === null)) return [];
  const first = turnOf(s.startFen) === s.userColour ? 0 : 1;
  const verdicts: MoveVerdict[] = [];
  for (let index = first; index < line.moves.length; index += 2) {
    if (index < (s.openingChoice?.plies ?? 0)) continue;
    const best = line.bestLines[index] ?? null;
    const score = line.scores[index] ?? null;
    if (best === null || score === null) verdicts.push({ kind: "notJudged", index });
    else if (best.move === line.moves[index]) verdicts.push({ kind: "best", index });
    else {
      const before = winChance(best.score);
      const after = winChance(score);
      const cost = Math.max(0, before - after);
      verdicts.push(
        cost >= COSTLY_THRESHOLD
          ? { kind: "costly", index, cost, shown: shownLoss(before, after), best, score }
          : { kind: "silent", index, cost },
      );
    }
  }
  return verdicts;
}

export type VerdictRow =
  /** Consecutive moves of the player's that were the engine's own choice, by index. */
  | { kind: "run"; from: number; to: number }
  | Extract<MoveVerdict, { kind: "costly" | "notJudged" }>
  /** A lesson's move: its lesson's row, whatever its verdict. */
  | { kind: "lesson"; index: number };

/**
 * The review's list of the player's moves (UX-116): runs of best moves, costly moves, moves not
 * judged and lessons' moves, each lesson's move (`lessons`, by index) its own row. A silent move
 * has no row, and it ends a run as every other row does.
 */
export function verdictRows(verdicts: MoveVerdict[], lessons: ReadonlySet<number>): VerdictRow[] {
  const rows: VerdictRow[] = [];
  let run: { kind: "run"; from: number; to: number } | null = null;
  for (const v of verdicts) {
    if (v.kind === "best" && !lessons.has(v.index)) {
      if (run) run.to = v.index;
      else rows.push((run = { kind: "run", from: v.index, to: v.index }));
      continue;
    }
    run = null;
    if (lessons.has(v.index)) rows.push({ kind: "lesson", index: v.index });
    else if (v.kind === "costly" || v.kind === "notJudged") rows.push(v);
  }
  return rows;
}

/**
 * The points of winning chances a lesson's move lost, from its own deeper search (UX-117), so
 * one move has one number, between the whole percentages the lesson's coach's note is given
 * (`explain.ts`); null when it has no diagnosed figures (a pack's rule, a game saved before
 * diagnosis) or they differ by less than the threshold, as a missed mate's can.
 */
export function lessonCost(
  l: Pick<FeatureLesson | RuleLesson, "source"> | Pick<DiagnosedLesson, "source" | "winBefore" | "winAfter">,
): number | null {
  if (l.source !== "diagnosis") return null;
  return l.winBefore - l.winAfter >= COSTLY_THRESHOLD ? shownLoss(l.winBefore, l.winAfter).points : null;
}
