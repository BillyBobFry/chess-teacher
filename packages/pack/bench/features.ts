/**
 * Times the packs' features against the core's on the positions the conformance sweep uses
 * (docs/spec/benchmark.md). Run: `pnpm --filter @chess-teacher/pack bench`.
 *
 * Both sides of every position, every feature that exists in both (all but `material`, which
 * no pack can express). The core parses a FEN once per position; a pack feature parses it
 * once per feature, since that is what `Feature.measure(fen, side)` offers, so the parse is
 * timed on its own too.
 */

import { performance } from "node:perf_hooks";
import { FEATURES_BY_NAME, Position, measureAll, type FeatureName } from "@chess-teacher/core";
import { packs } from "../test/packs.ts";
import { POSITION_SETS } from "../test/positions.ts";

const SIDES = ["w", "b"] as const;
const ROUNDS = 5;

const fens = POSITION_SETS.flatMap(({ fens }) => fens);
const isCoreFeature = (id: string): id is FeatureName => Object.hasOwn(FEATURES_BY_NAME, id);
/** The pack features the core also measures, each with the core's name for it. */
const features = packs
  .flatMap(({ pack }) => pack.features)
  .flatMap((f) => (isCoreFeature(f.id) ? [{ ...f, name: f.id }] : []));
const names = features.map((f) => f.name);

/** The fastest of ROUNDS runs, in ms per position (both sides), after one warm-up run. */
function time(run: (fen: string) => void): number {
  const once = () => {
    const start = performance.now();
    for (const fen of fens) run(fen);
    return (performance.now() - start) / fens.length;
  };
  once();
  return Math.min(...Array.from({ length: ROUNDS }, once));
}

const parse = time((fen) => {
  for (let i = 0; i < SIDES.length; i++) new Position(fen);
});
const core = time((fen) => {
  for (const side of SIDES) {
    const pos = new Position(fen);
    for (const name of names) FEATURES_BY_NAME[name].measure(pos, side);
  }
});
const pack = time((fen) => {
  for (const side of SIDES) for (const f of features) f.measure(fen, side);
});
const coreAll = time((fen) => {
  for (const side of SIDES) measureAll(new Position(fen), side);
});

const perFeature = features.map((f) => {
  const ms = time((fen) => {
    for (const side of SIDES) f.measure(fen, side);
  });
  const c = time((fen) => {
    for (const side of SIDES) FEATURES_BY_NAME[f.name].measure(new Position(fen), side);
  });
  return { feature: f.id, packMs: ms, coreMs: c, ratio: ms / c };
});

// lineValues (packages/core/src/lessons.ts) measures every feature for one side on the
// position before the move and on each ply of two lines of up to 8 plies: 17 positions.
const LINE_POSITIONS = 17;
const perSide = (ms: number) => ms / SIDES.length;
const fmt = (ms: number) => ms.toFixed(3);

console.log(`${fens.length} positions, both sides, ${features.length} features: ${names.join(", ")}`);
console.log(`FEN parse (Position)   ${fmt(parse)} ms per position`);
console.log(`core, same features    ${fmt(core)} ms per position`);
console.log(`pack, same features    ${fmt(pack)} ms per position (${(pack / core).toFixed(1)}x the core)`);
console.log(`core measureAll        ${fmt(coreAll)} ms per position (with material's capture search)`);
console.log(
  `per user move (17 positions, one side): core ${fmt(LINE_POSITIONS * perSide(coreAll))} ms, ` +
    `packs + core material ${fmt(LINE_POSITIONS * (perSide(pack) + perSide(coreAll - core)))} ms`,
);
console.table(
  perFeature.map((r) => ({
    feature: r.feature,
    "pack ms": fmt(r.packMs),
    "core ms": fmt(r.coreMs),
    ratio: r.ratio.toFixed(1),
  })),
);
