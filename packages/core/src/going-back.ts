/**
 * Going back: rewinding to before a lesson's mistake, and taking back the player's latest move.
 * Going back past a revealed lesson keeps the line left behind as a branch. A test game never
 * goes back: it is the player's moves as they played them.
 */

import { plyOf, turnOf } from "./game.ts";
import type { Lesson } from "./lessons.ts";
import { isTestGame, type Branch, type SessionState } from "./session.ts";
import { clone, currentLine } from "./session-copy.ts";
import { moveVerdicts } from "./verdicts.ts";

/**
 * Moves taken back or rewound take their records (evaluations, mating lines, how the opponent
 * chose them, the engine's best lines) with them. Call it after updating the lessons' statuses.
 * If a revealed lesson's real moves are among those going, the line is kept as a branch first, so
 * the review can still show what happened, and play goes on as a new line: only the player's
 * going back past a lesson they were shown makes one. What the player's moves going lost is kept
 * either way (`SessionState.undone`), as the line left behind isn't the game's line.
 */
function backTo(s: SessionState, moves: number): void {
  if (s.undone) {
    for (const v of moveVerdicts(s, s)) {
      if (v.index < moves || v.kind === "notJudged") continue;
      s.undone.judged += 1;
      if (v.kind !== "best") s.undone.loss += v.cost;
    }
  }
  const start = plyOf(s.startFen);
  // The lesson's story (its mistake to its outcome) goes past where play goes back to.
  const pastCut = (l: Lesson) => l.resolvedPly !== null && l.resolvedPly - start > moves;
  const old = s.line;
  if (s.lessons.some((l) => l.line === old && l.status === "triggered" && pastCut(l))) {
    s.branches.push(currentLine(s));
    s.line = Math.max(old, ...s.branches.map((b) => b.id)) + 1;
    // Lessons told entirely before the cut, and those still pending, carry on with the new line.
    for (const l of s.lessons) {
      if (l.line === old && l.status !== "rewound" && (l.status === "pending" || !pastCut(l))) {
        l.line = s.line;
      }
    }
  }
  Object.assign(s, firstMoves(s, moves));
  s.analysis = null;
}

/** A line of play's per-move records: each is indexed like its moves. */
type LineRecords = Omit<Branch, "id">;

/** A line's first `moves` moves, with the records that go with them. */
function firstMoves(line: LineRecords, moves: number): LineRecords {
  return {
    moves: line.moves.slice(0, moves),
    scores: line.scores.slice(0, moves),
    mateLines: line.mateLines.slice(0, moves),
    modes: line.modes.slice(0, moves),
    bestLines: line.bestLines.slice(0, moves),
  };
}

/** Go back to the position before a lesson's mistake. */
export function rewind(state: SessionState, lessonId: number): SessionState {
  if (isTestGame(state)) throw new Error("A test game can't be rewound.");
  const s = clone(state);
  const target = s.lessons.find((l) => l.id === lessonId);
  if (!target) throw new Error(`No lesson ${lessonId}`);
  for (const l of s.lessons) {
    if (l.line !== s.line || l === target || l.status === "triggered" || l.status === "rewound") continue;
    if (l.ply >= target.ply) {
      if (l.status === "pending") l.status = "rewound";
    } else if (l.resolvedPly !== null && l.resolvedPly > target.ply) {
      // Fixed, expired or overtaken by moves that are going: it's pending again on the new line.
      l.status = "pending";
      l.resolvedPly = null;
    }
  }
  backTo(s, target.ply - plyOf(s.startFen));
  s.rewinds += 1;
  return s;
}

/**
 * The indices of the player's moves in `moves`, in order, but for those of an opening the
 * player chose to start from, which weren't their choices.
 */
export function playersMoves(
  s: Pick<SessionState, "startFen" | "userColour" | "openingChoice">,
  moves: string[],
): number[] {
  const first = turnOf(s.startFen) === s.userColour ? 0 : 1;
  const indices: number[] = [];
  for (let index = first; index < moves.length; index += 2)
    if (index >= (s.openingChoice?.plies ?? 0)) indices.push(index);
  return indices;
}

/** Index in `moves` of the user's latest move (`playersMoves`), or -1 if they haven't moved yet. */
function lastUserMoveIndex(
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "openingChoice">,
): number {
  return playersMoves(s, s.moves).at(-1) ?? -1;
}

/** Whether the player has made a move of their own: an opening's line chose its moves, not them. */
export const hasUserMoved = (
  s: Pick<SessionState, "startFen" | "moves" | "userColour" | "openingChoice">,
): boolean => lastUserMoveIndex(s) >= 0;

export const canTakeBack = (s: SessionState): boolean => !isTestGame(s) && lastUserMoveIndex(s) >= 0;

/**
 * Take back the user's latest move, and the opponent's reply if it was played, so it's the
 * user's turn in the position before their move. Lessons made by those moves no longer
 * count ("rewound") but stay, so lesson ids stay unique (the server keys explanations by
 * them); lessons those moves fixed, superseded or expired are pending again.
 * Lessons already revealed stay revealed: the player has seen them. Null if the user
 * hasn't moved yet, or in a test game.
 */
export function takeBack(state: SessionState): SessionState | null {
  if (!canTakeBack(state)) return null;
  const index = lastUserMoveIndex(state);
  const s = clone(state);
  const ply = plyOf(s.startFen) + index;
  for (const l of s.lessons) {
    if (l.line !== s.line || l.status === "triggered" || l.status === "rewound") continue;
    if (l.ply >= ply) {
      l.status = "rewound";
    } else if (l.resolvedPly !== null && l.resolvedPly > ply) {
      l.status = "pending";
      l.resolvedPly = null;
    }
  }
  backTo(s, index);
  if (s.takebacks !== null) s.takebacks += 1;
  return s;
}
