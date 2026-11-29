/**
 * Times the packs' rules on every move of the seeded random games (docs/spec/benchmark.md,
 * Rules). Run: `pnpm --filter @chess-teacher/pack bench:rules`.
 *
 * A rule reads two positions, so it costs a fraction of the feature path (17 positions, every
 * feature). What a move costs is the facts (replaying the game to build `before`, `after`,
 * `move` and `history`) plus each rule. The engine's verdict is made up, so that every rule
 * runs rather than being skipped; what it says only changes whether a rule fires.
 */

import { performance } from "node:perf_hooks";
import { Chess } from "chess.js";
import { STANDARD_START, gameFacts, moveFacts, type MoveFacts, type MoveInput } from "../src/index.ts";
import { packs } from "../test/packs.ts";
import { RANDOM_GAMES } from "../test/positions.ts";

const ROUNDS = 5;
const rules = packs.flatMap(({ pack }) => pack.rules);

/** The fastest of ROUNDS runs, after one warm-up run. */
function time(run: () => void): number {
  const once = () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  once();
  return Math.min(...Array.from({ length: ROUNDS }, once));
}

function verdicts(moves: string[]): MoveInput["eval"][] {
  const chess = new Chess();
  return moves.map((m) => {
    const best = chess.moves({ verbose: true })[0];
    chess.move(m);
    return best ? { before: 0, after: -200, best: best.lan } : null;
  });
}

const games = RANDOM_GAMES.map((g) => ({ moves: g.moves, evals: verdicts(g.moves) }));
const facts: MoveFacts[] = games.flatMap((g) => gameFacts(STANDARD_START, g.moves, g.evals));
const moves = facts.length;
const fmt = (ms: number) => ms.toFixed(4);

console.log(`${games.length} games, ${moves} moves, ${rules.length} rules`);

// The facts, built for a whole game in one replay: per move, amortised.
const oneReplay = time(() => {
  for (const g of games) gameFacts(STANDARD_START, g.moves, g.evals);
});
console.log(`facts, one replay per game   ${fmt(oneReplay / moves)} ms per move`);

// The facts for one move, as moveFacts builds them: the whole game replayed up to it.
for (const ply of [1, 20, 40, 80]) {
  const sample = games.filter((g) => g.moves.length >= ply);
  const ms = time(() => {
    for (const g of sample)
      moveFacts({ start: STANDARD_START, moves: g.moves.slice(0, ply), eval: g.evals[ply - 1] ?? null });
  });
  const move = `(move ${Math.ceil(ply / 2)})`;
  console.log(
    `facts for ply ${String(ply).padEnd(3)} ${move.padEnd(10)} alone ${fmt(ms / sample.length)} ms`,
  );
}

const perRule = rules.map((rule) => {
  const ms = time(() => {
    for (const f of facts) rule.evaluate(f);
  });
  const fired = facts.filter((f) => rule.evaluate(f).outcome === "fires").length;
  return { rule: rule.id, "ms per move": fmt(ms / moves), "fires on": `${fired} of ${moves}` };
});
const all = time(() => {
  for (const f of facts) for (const rule of rules) rule.evaluate(f);
});
console.table(perRule);
console.log(`all ${rules.length} rules                  ${fmt(all / moves)} ms per move`);
console.log(`mean per rule                ${fmt(all / moves / rules.length)} ms per move`);
