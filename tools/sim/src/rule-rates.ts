/**
 * Research: how often would the packs' rules fire in real play, and on the moves the live
 * path (diagnose) already teaches? (docs/spec/benchmark.md, Rules.)
 *
 * Replays the recorded games (tools/sim/games) through the session, then judges every user
 * move with every rule, using the engine's own analysis from the recording: the best move and
 * its score before the move, the game's recorded score after it and the engine's expected
 * reply. It counts firings, not lessons: the session's one lesson a move and its count of
 * lessons a rule aren't applied.
 *
 * Usage: pnpm --filter @chess-teacher/sim exec tsx src/rule-rates.ts
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gameOf, plyOf } from "@chess-teacher/core";
import { gameFacts, loadPack, type EvalInput } from "@chess-teacher/pack";
import { enginesFor, loadGames, startOf, step } from "../test/games.ts";

const PACKS = join(import.meta.dirname, "..", "..", "..", "packs");
const rules = readdirSync(PACKS)
  .filter((f) => f.endsWith(".yaml"))
  .flatMap((f) => loadPack(readFileSync(join(PACKS, f), "utf8")).rules);

const counts = new Map(rules.map((r) => [r.id, { fires: 0, vetoed: 0, alsoTaught: 0 }]));
let userMoves = 0;
let taught = 0;

for (const { name, game } of loadGames()) {
  const engines = enginesFor(game);
  let state = startOf(game);
  for (const s of game.steps) state = (await step(state, s, engines)).state;

  // The engine's analysis of a position, as the game recorded it before the user moved.
  const analysis = (fen: string, multipv = game.config.analysisMultipv) =>
    game.engineCalls.analyst.find(
      (c) =>
        c.op === "analyse" && c.fen === fen && c.multipv === multipv && c.depth === game.config.analysisDepth,
    );
  const userTurn = (i: number) => gameOf({ startFen: state.startFen, moves: state.moves.slice(0, i) });
  const evals = state.moves.map((_, i): EvalInput | null => {
    const before = userTurn(i);
    if (before.turn !== state.userColour) return null;
    const call = analysis(before.fen);
    const best = call?.op === "analyse" ? call.result[0] : undefined;
    const after = state.scores[i];
    // The engine's expected reply: the first move of its line after the move, as the session reads it.
    const next = analysis(gameOf({ startFen: state.startFen, moves: state.moves.slice(0, i + 1) }).fen, 1);
    const reply = next?.op === "analyse" ? next.result[0]?.pv[0] : undefined;
    return best && after !== undefined && after !== null
      ? { before: best.score, after, best: best.move, ...(reply ? { reply } : {}) }
      : null;
  });
  const lessonPlies = new Set(state.lessons.filter((l) => l.source === "diagnosis").map((l) => l.ply));
  const start = plyOf(state.startFen);
  const facts = gameFacts(state.startFen, state.moves, evals);
  facts.forEach((f, i) => {
    if (f.me !== state.userColour || !evals[i]) return;
    userMoves++;
    const isTaught = lessonPlies.has(start + i);
    if (isTaught) taught++;
    for (const rule of rules) {
      const outcome = rule.evaluate(f).outcome;
      const c = counts.get(rule.id);
      if (!c) continue;
      if (outcome === "fires") {
        c.fires++;
        if (isTaught) c.alsoTaught++;
      } else if (outcome === "vetoed") c.vetoed++;
    }
  });
  console.log(`${name}: ${state.moves.length} moves, ${lessonPlies.size} diagnosed lessons`);
}

console.log(`\n${userMoves} user moves with an engine verdict; diagnose taught ${taught} of them`);
console.table(
  [...counts].map(([rule, c]) => ({
    rule,
    fires: c.fires,
    "vetoed by the engine": c.vetoed,
    "fires where diagnose taught": c.alsoTaught,
  })),
);
