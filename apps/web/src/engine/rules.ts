/**
 * The rules the app judges the player's moves with: our own principle packs, built in. Loaded
 * once, in a chunk of its own, as the engines start (CEL, YAML and the pack schema are only
 * needed here).
 *
 * Their examples aren't run here. `packages/pack`'s tests run every example of every built-in
 * pack in CI, and the examples are most of what loading costs: games played through chess.js,
 * 100 to 500 ms on a first load against about 100 ms without. A pack from anywhere else would
 * be loaded with them.
 */

import type { RuleJudge } from "@chess-teacher/core";
import { RuleBook, loadPack } from "@chess-teacher/pack";
import material from "../../../../packs/material.yaml?raw";
import opening from "../../../../packs/opening.yaml?raw";
import pieces from "../../../../packs/pieces.yaml?raw";

/**
 * The packs with rules, in the order their rules win when several fire on one move: material
 * first, the most concrete lesson, as it is for the feature lessons (`detectMistake`).
 */
const BUILT_IN = [material, pieces, opening];

export function builtInRules(): RuleJudge {
  const packs = BUILT_IN.map((yaml) => loadPack(yaml, { examples: false }));
  for (const pack of packs) {
    for (const s of pack.skipped) console.error(`Rule ${pack.source.pack}/${s.id} skipped: ${s.reason}`);
  }
  return new RuleBook(packs, ({ rule, error }) =>
    console.error(`Rule ${rule ?? "judging"} failed (${error.code}): ${error.message}`),
  );
}
