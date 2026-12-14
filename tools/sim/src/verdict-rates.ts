/**
 * Research for move verdicts (architecture §5.4, PR 1): replays the recorded games
 * (tools/sim/games) through the session, judges the player's moves on every line with
 * `moveVerdicts`, and prints what the hypotheses there need:
 *
 * - how often a costly move's stored line ends before the difference shows on the board. The
 *   recordings keep no evaluation for the end of a stored line, so this is measured on the board
 *   alone (`differenceShows`): the settled material balance at the end of the engine's line is at
 *   least a pawn better for the player than after as many moves of what was played, or either
 *   line ends in checkmate;
 * - how often the two searches (`bestLines[i].score` before the move, `scores[i]` after it)
 *   disagree by COSTLY_THRESHOLD points of winning chances or more on a move that is best, the
 *   engine's own choice, so the noise the clamp and threshold must absorb;
 * - how many of the player's moves are best, costly, silent and not judged;
 * - how many diagnosed lessons' moves are under the threshold by the verdict's scores (the
 *   recordings' depth) and by the lesson's own deeper figures (`lessonCost`);
 * - with the best lines taken away, as a game saved before version 12 (stage 2): how many moves
 *   the scores alone make candidates (`moveCandidates`), and how those fall by the verdict.
 *
 * Usage: pnpm --filter @chess-teacher/sim exec tsx src/verdict-rates.ts
 */

import {
  COSTLY_THRESHOLD,
  Game,
  differenceShows,
  lessonCost,
  lessonIndex,
  lineOf,
  moveCandidates,
  moveVerdicts,
  winChance,
  type SessionState,
} from "@chess-teacher/core";
import { enginesFor, loadGames, startOf, step } from "../test/games.ts";

const count = { best: 0, costly: 0, silent: 0, notJudged: 0 };
let bestDisagree = 0;
let costlyLines = 0;
let endsBeforeShown = 0;
let lessonMoves = 0;
let lessonUnderAtRecording = 0;
let lessonUnderDeeper = 0;
const lessonVerdicts = { best: 0, costly: 0, silent: 0, notJudged: 0 };
/** Candidates without best lines, by their verdict with them; and costly moves that aren't one. */
const candidateVerdicts = { best: 0, costly: 0, silent: 0, notJudged: 0 };
let costlyNotCandidates = 0;
const depths = new Set<number>();

/** Whether the difference between the engine's line and what was played shows at their ends. */
function shows(state: SessionState, moves: string[], index: number, engineLine: string[]): boolean {
  const fenBefore = new Game(state.startFen, moves.slice(0, index)).fen;
  return differenceShows(fenBefore, state.userColour, engineLine, moves.slice(index));
}

for (const { name, game } of loadGames()) {
  depths.add(game.config.analysisDepth);
  const engines = enginesFor(game);
  let state = startOf(game);
  for (const s of game.steps) state = (await step(state, s, engines)).state;

  const lines = [state.line, ...state.branches.map((b) => b.id)];
  let judged = 0;
  for (const id of lines) {
    const line = lineOf(state, id);
    // A branch shares its first moves with a later line: count each move once, on the game's line.
    const shared = id === state.line ? 0 : sharedPrefix(state, line.moves);
    const candidates = new Set(
      moveCandidates(state, { ...line, bestLines: line.bestLines.map(() => null) }).map((c) => c.index),
    );
    for (const v of moveVerdicts(state, line)) {
      if (v.index < shared) continue;
      if (candidates.has(v.index)) candidateVerdicts[v.kind]++;
      else if (v.kind === "costly") costlyNotCandidates++;
      count[v.kind]++;
      judged++;
      if (v.kind === "best") {
        const best = line.bestLines[v.index];
        const score = line.scores[v.index];
        if (best && score !== null && score !== undefined) {
          if (Math.abs(winChance(best.score) - winChance(score)) >= COSTLY_THRESHOLD) bestDisagree++;
        }
      }
      if (v.kind === "costly") {
        costlyLines++;
        if (!shows(state, line.moves, v.index, v.best.line)) endsBeforeShown++;
      }
    }
  }

  for (const lesson of state.lessons) {
    if (lesson.source !== "diagnosis" || lesson.status === "rewound") continue;
    const line = lineOf(state, state.branches.some((b) => b.id === lesson.line) ? lesson.line : state.line);
    const index = lessonIndex(state, lesson);
    const verdict = moveVerdicts(state, line).find((v) => v.index === index);
    lessonMoves++;
    if (verdict) lessonVerdicts[verdict.kind]++;
    if (verdict?.kind !== "costly") lessonUnderAtRecording++;
    if (lessonCost(lesson) === null) lessonUnderDeeper++;
  }
  console.log(
    `${name}: ${state.moves.length} moves, ${state.branches.length} lines left behind, ${judged} verdicts`,
  );
}

/** How many of `moves` a later line also starts with, so they are counted there. */
function sharedPrefix(state: SessionState, moves: string[]): number {
  let most = 0;
  for (const other of [state.moves, ...state.branches.map((b) => b.moves)]) {
    if (other === moves) continue;
    let i = 0;
    while (i < moves.length && i < other.length && moves[i] === other[i]) i++;
    most = Math.max(most, i);
  }
  return most;
}

const total = count.best + count.costly + count.silent + count.notJudged;
const pct = (n: number, of: number) => (of ? `${((100 * n) / of).toFixed(1)}%` : "n/a");
console.log(`\nRecorded at depth ${[...depths].join(", ")}; threshold ${COSTLY_THRESHOLD} points.`);
console.table({
  best: { moves: count.best, share: pct(count.best, total) },
  costly: { moves: count.costly, share: pct(count.costly, total) },
  silent: { moves: count.silent, share: pct(count.silent, total) },
  "not judged": { moves: count.notJudged, share: pct(count.notJudged, total) },
});
console.log(
  `Best moves whose two scores disagree by ${COSTLY_THRESHOLD} points or more: ${bestDisagree} of ${count.best} (${pct(bestDisagree, count.best)})`,
);
console.log(
  `Costly moves whose stored line ends before the difference shows on the board: ${endsBeforeShown} of ${costlyLines} (${pct(endsBeforeShown, costlyLines)})`,
);
console.log(
  `Diagnosed lessons' moves under the threshold: ${lessonUnderAtRecording} of ${lessonMoves} by the verdict's scores, ${lessonUnderDeeper} of ${lessonMoves} by the lesson's own figures`,
);
console.log(`Their verdicts: ${JSON.stringify(lessonVerdicts)}`);
console.log(
  `Without best lines, candidates by their verdict: ${JSON.stringify(candidateVerdicts)}; costly moves that are not candidates: ${costlyNotCandidates} of ${count.costly}`,
);
