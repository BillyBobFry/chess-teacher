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
import type { AnalyseOptions, Engine, StopSignal } from "./engine.ts";
import { Game, cleanLine } from "./game.ts";
import type { DiagnosedLesson, FeatureLesson, RuleLesson } from "./lessons.ts";
import { playersMoves } from "./players-moves.ts";
import { undoneOf, type SavedSessionState } from "./saved.ts";
import { bestLineOf, type BestLine, type Branch, type SessionState, type UndoneLoss } from "./session.ts";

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
  /**
   * Under the threshold, or of equal value but not the engine's choice: so small it may be noise,
   * so it has no figure. `best` is the engine's choice, which its panel names once the player
   * selects the move (UX-127).
   */
  | { kind: "silent"; index: number; cost: number; best: BestLine }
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
 * What the moves `verdicts` judge lost, added up: a best move loses nothing, a silent or costly one
 * its cost, and a move the save couldn't judge is left out. The one rule for the moves a game kept
 * (`gameLoss`) and those going back undid (`SessionState.undone`), so the two can be averaged.
 */
export function totalLoss(verdicts: readonly MoveVerdict[]): UndoneLoss {
  let loss = 0;
  let judged = 0;
  for (const v of verdicts) {
    if (v.kind === "notJudged") continue;
    judged += 1;
    if (v.kind !== "best") loss += v.cost;
  }
  return { loss, judged };
}

/**
 * How many points of winning chances the player's moves lost on average, on the line the game
 * ended on, by their verdicts (`moveVerdicts`, `totalLoss`). `judged` is how many moves it
 * averages. Null for a game saved before best lines (version 12), whose moves have no verdicts,
 * or with no move judged. Read from the save as it is, so an older one needs no upgrade.
 */
export function gameLoss(s: SavedSessionState): { loss: number; judged: number } | null {
  if (s.version < 12) return null;
  const verdicts = moveVerdicts(s, { moves: s.moves, scores: s.scores ?? [], bestLines: s.bestLines ?? [] });
  const { loss, judged } = totalLoss(verdicts);
  return judged === 0 ? null : { loss: loss / judged, judged };
}

/**
 * `gameLoss` with the player's moves that going back undid (`SessionState.undone`): every move
 * the player played and the save could judge, whether or not it stayed. Null when `gameLoss` is,
 * and for a game saved before version 17, which didn't keep what undone moves lost.
 */
export function gameLossWithUndone(s: SavedSessionState): { loss: number; judged: number } | null {
  const kept = gameLoss(s);
  const { undone } = undoneOf(s);
  if (!kept || !undone) return null;
  const judged = kept.judged + undone.judged;
  return { loss: (kept.loss * kept.judged + undone.loss) / judged, judged };
}

/** The verdict on the move `played` at `index`, against the engine's `best` before it. */
function verdictOf(index: number, played: string | undefined, best: BestLine, score: number): MoveVerdict {
  if (best.move === played) return { kind: "best", index };
  const before = winChance(best.score);
  const after = winChance(score);
  const cost = Math.max(0, before - after);
  return cost >= COSTLY_THRESHOLD
    ? { kind: "costly", index, cost, shown: shownLoss(before, after), best, score }
    : { kind: "silent", index, cost, best };
}

/** The least a move must lose, in centipawns and in points of winning chances (`lostByScores`). */
export const CANDIDATE_MIN_LOSS_CP = 150;
export const CANDIDATE_MIN_WIN_DROP = 10;
/** A mate counts as this many centipawns in a move's loss. */
const CANDIDATE_LOSS_CAP_CP = 1000;

const capped = (score: number) => Math.max(-CANDIDATE_LOSS_CAP_CP, Math.min(CANDIDATE_LOSS_CAP_CP, score));

/** How many centipawns a move lost, by the player's score before it and after it, a mate capped. */
export const cappedLoss = (before: number, after: number): number => capped(before) - capped(after);

/**
 * Whether the scores alone say a move may be costly: the score before it (after the opponent's
 * move, which is the best move's score) against the score after it. The one rule that picks both
 * an old save's candidates (`moveCandidates`) and the moves a coach's note goes on (D18,
 * `noteCandidates` in apps/api/src/game-explanation.ts). Both bounds, so a move that leaves a won
 * game still won is not one for the pawns it gave back.
 */
export const lostByScores = (before: number, after: number): boolean =>
  cappedLoss(before, after) >= CANDIDATE_MIN_LOSS_CP &&
  winChance(before) - winChance(after) >= CANDIDATE_MIN_WIN_DROP;

/**
 * A move of a game saved before best lines (version 12) that may be costly by its scores
 * (`lostByScores`), which only a search can tell (`checkMove`).
 */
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
  return playersMoves(s, line.moves).flatMap((index): MoveCandidate[] => {
    const before = line.scores[index - 1] ?? null;
    const after = line.scores[index] ?? null;
    if (before === null || after === null) return [];
    return lostByScores(before, after) ? [{ kind: "candidate", index }] : [];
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
 * EXTEND_PLIES at most: less where the engine's line stops or the game ends. `progress` hears how
 * many plies it has added after each search. Once `signal` is aborted it asks nothing more, and
 * the search under way stops and rejects with `AnalysisCancelled`. Rejects if the engine adds no
 * move, as a line that goes no further is no extension.
 */
export async function extendLine(
  engine: Engine,
  depth: number,
  from: { fenBefore: string; line: readonly string[] },
  run: { progress: (plies: number) => void; signal: StopSignal },
): Promise<string[]> {
  const game = new Game(from.fenBefore, from.line);
  const added: string[] = [];
  while (added.length < EXTEND_PLIES && !game.isGameOver() && !run.signal.aborted) {
    const [top] = await engine.analyse(game.fen, { depth, multipv: 1, signal: run.signal });
    const next = top ? cleanLine(game.fen, top.pv, EXTEND_PLIES - added.length) : [];
    if (next.length === 0) break;
    for (const move of next) {
      game.push(move);
      added.push(move);
    }
    run.progress(added.length);
  }
  if (added.length === 0 && !run.signal.aborted)
    throw new Error(`The engine found no move after ${game.fen}`);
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

/**
 * The winning chances a lesson's move lost, from its own deeper search (UX-117), so one move has
 * one number: the whole percentages the lesson's coach's note is given (`explain.ts`) and the
 * lesson view shows (UX-125), and the points between them. Null when it has no diagnosed figures
 * (a pack's rule, a game saved before diagnosis) or they differ by less than the threshold, as a
 * missed mate's can.
 */
export function lessonLoss(
  l: Pick<FeatureLesson | RuleLesson, "source"> | Pick<DiagnosedLesson, "source" | "winBefore" | "winAfter">,
): ShownLoss | null {
  if (l.source !== "diagnosis") return null;
  return l.winBefore - l.winAfter >= COSTLY_THRESHOLD ? shownLoss(l.winBefore, l.winAfter) : null;
}
