/**
 * Move verdicts (architecture §5.4, UX-115 to UX-121): each of the player's moves on a line,
 * judged against the engine's best move before it, from what every save since version 12 keeps
 * (`bestLines`, `scores`). Derived each time, never saved. A game saved before then has only
 * its scores: its likely costly moves are candidates, each checked by a search on the device
 * when the player asks (`checkMove`), and a stored line can be extended the same way
 * (`extendLine`).
 */

import { settledBalance, type Colour } from "./board.ts";
import { winChance } from "./diagnose.ts";
import type { AnalyseOptions, Engine } from "./engine.ts";
import { Game, cleanLine, turnOf } from "./game.ts";
import type { DiagnosedLesson, FeatureLesson, RuleLesson } from "./lessons.ts";
import { bestLineOf, type BestLine, type Branch, type SessionState } from "./session.ts";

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
  return playersMoves(s, line.moves).map((index) => {
    const best = line.bestLines[index] ?? null;
    const score = line.scores[index] ?? null;
    return best === null || score === null
      ? { kind: "notJudged", index }
      : verdictOf(index, line.moves[index], best, score);
  });
}

/**
 * The indices of the player's moves in `moves`, in order, but for those of an opening the
 * player chose to start from, which weren't their choices.
 */
function playersMoves(s: Pick<SessionState, "startFen" | "userColour" | "openingChoice">, moves: string[]) {
  const first = turnOf(s.startFen) === s.userColour ? 0 : 1;
  const indices: number[] = [];
  for (let index = first; index < moves.length; index += 2)
    if (index >= (s.openingChoice?.plies ?? 0)) indices.push(index);
  return indices;
}

/** The verdict on the move `played` at `index`, against the engine's `best` before it. */
function verdictOf(index: number, played: string | undefined, best: BestLine, score: number): MoveVerdict {
  if (best.move === played) return { kind: "best", index };
  const before = winChance(best.score);
  const after = winChance(score);
  const cost = Math.max(0, before - after);
  return cost >= COSTLY_THRESHOLD
    ? { kind: "costly", index, cost, shown: shownLoss(before, after), best, score }
    : { kind: "silent", index, cost };
}

/**
 * A candidate is a move of a game saved before best lines (version 12) that the scores alone
 * say may be costly: the score before it (after the opponent's move, which is the best move's
 * score) against the score after it, by the rule that picks the moves a coach's note goes on
 * (D18, `noteCandidates` in apps/api/src/game-explanation.ts), whose constants these repeat: a
 * test there checks the two agree. Both bounds, so a move that leaves a won game still won is
 * not one for the pawns it gave back.
 */
export const CANDIDATE_MIN_LOSS_CP = 150;
export const CANDIDATE_MIN_WIN_DROP = 10;
/** A mate counts as this many centipawns in a candidate's loss, as in D18's rule. */
const CANDIDATE_LOSS_CAP_CP = 1000;

/** A move that may be costly, which only a search can tell (`checkMove`). */
export interface MoveCandidate {
  kind: "candidate";
  index: number;
}

/**
 * The candidates on `line` (`lineOf`), in order, by index: none for a line with best lines,
 * whose moves have verdicts (`moveVerdicts`). Only where the line has a score on both sides of
 * the move, so never the player's first move from the start.
 */
export function moveCandidates(
  s: Pick<SessionState, "startFen" | "userColour" | "openingChoice">,
  line: Pick<Branch, "moves" | "scores" | "bestLines">,
): MoveCandidate[] {
  if (line.bestLines.some((b) => b !== null)) return [];
  const capped = (score: number) => Math.max(-CANDIDATE_LOSS_CAP_CP, Math.min(CANDIDATE_LOSS_CAP_CP, score));
  return playersMoves(s, line.moves).flatMap((index): MoveCandidate[] => {
    const before = line.scores[index - 1] ?? null;
    const after = line.scores[index] ?? null;
    if (before === null || after === null) return [];
    const lost = capped(before) - capped(after) >= CANDIDATE_MIN_LOSS_CP;
    return lost && winChance(before) - winChance(after) >= CANDIDATE_MIN_WIN_DROP
      ? [{ kind: "candidate", index }]
      : [];
  });
}

/**
 * The verdict on the player's move `played` at `index`, from `fenBefore`, by a search there
 * now: the same verdict `moveVerdicts` gives from a save's best line, against the score the
 * save has after the move. Rejects if the search finds no move.
 */
export async function checkMove(
  engine: Engine,
  opts: AnalyseOptions,
  move: { fenBefore: string; index: number; played: string; score: number },
): Promise<MoveVerdict> {
  const [top] = await engine.analyse(move.fenBefore, opts);
  const best = top ? bestLineOf(move.fenBefore, top) : null;
  if (!best) throw new Error(`The engine found no move in ${move.fenBefore}`);
  return verdictOf(move.index, move.played, best, move.score);
}

/** How many plies `extendLine` adds to a line at most. */
export const EXTEND_PLIES = 10;

/**
 * `line` from `fenBefore`, extended by the engine's line from its end, search after search, by
 * EXTEND_PLIES at most: less where the engine's line stops or the game ends, or once `stopped`.
 * `progress` hears how many plies it has added after each search. Rejects if the engine adds
 * no move, as a line that goes no further is no extension.
 */
export async function extendLine(
  engine: Engine,
  depth: number,
  from: { fenBefore: string; line: readonly string[] },
  run: { progress: (plies: number) => void; stopped: () => boolean },
): Promise<string[]> {
  const game = new Game(from.fenBefore, from.line);
  const added: string[] = [];
  while (added.length < EXTEND_PLIES && !game.isGameOver() && !run.stopped()) {
    const [top] = await engine.analyse(game.fen, { depth, multipv: 1 });
    const next = top ? cleanLine(game.fen, top.pv, EXTEND_PLIES - added.length) : [];
    if (next.length === 0) break;
    for (const move of next) {
      game.push(move);
      added.push(move);
    }
    run.progress(added.length);
  }
  if (added.length === 0 && !run.stopped()) throw new Error(`The engine found no move after ${game.fen}`);
  return [...from.line, ...added];
}

/**
 * Whether the difference between the engine's line (`better`) and what was played shows on the
 * board at their ends, from `fenBefore`: the settled material balance at the end of the engine's
 * line is a pawn or more better for `userColour` than after as many plies of what was played,
 * or either ends in checkmate. On the board alone, as a line's last position has no evaluation.
 */
export function differenceShows(
  fenBefore: string,
  userColour: Colour,
  better: readonly string[],
  played: readonly string[],
): boolean {
  const engine = new Game(fenBefore, better);
  const real = new Game(fenBefore, played.slice(0, better.length));
  if (engine.isCheckmate() || real.isCheckmate()) return true;
  return settledBalance(engine.fen, userColour) - settledBalance(real.fen, userColour) >= 1;
}

export type VerdictRow =
  /** Consecutive moves of the player's that were the engine's own choice, by index. */
  | { kind: "run"; from: number; to: number }
  | Extract<MoveVerdict, { kind: "costly" | "notJudged" }>
  | MoveCandidate
  /** A lesson's move: its lesson's row, whatever its verdict. */
  | { kind: "lesson"; index: number };

/**
 * The review's list of the player's moves (UX-116): runs of best moves, costly moves, moves not
 * judged, candidates (a game saved before best lines has only those) and lessons' moves, each
 * lesson's move (`lessons`, by index) its own row. A silent move has no row, and it ends a run
 * as every other row does.
 */
export function verdictRows(
  verdicts: readonly (MoveVerdict | MoveCandidate)[],
  lessons: ReadonlySet<number>,
): VerdictRow[] {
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
    else if (v.kind === "costly" || v.kind === "notJudged" || v.kind === "candidate") rows.push(v);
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
