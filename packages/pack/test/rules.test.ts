/**
 * Every rule in every pack gives what its examples say (docs/spec/rules.md, Examples), and
 * evaluates without an error on every move of the seeded random games. Loading a pack already
 * refuses one whose examples fail; this reports each example on its own.
 */

import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { Position, hanging, squareName } from "@chess-teacher/core";
import { STANDARD_START, exampleMismatch, gameFacts, loadPack, type MoveInput } from "../src/index.ts";
import { packs } from "./packs.ts";
import { POSITION_SETS, RANDOM_GAMES } from "./positions.ts";

for (const { file, pack } of packs) {
  for (const rule of pack.rules) {
    describe(`packs/${file} ${rule.id}`, () => {
      it.each(rule.source.examples)("$expect: $moves", (ex) => {
        expect(exampleMismatch(rule, ex)).toBeNull();
      });
    });
  }
}

it("loads every rule of our packs: none could cost more than a host allows", () => {
  expect(packs.flatMap(({ pack }) => pack.skipped)).toEqual([]);
});

const rules = packs.flatMap(({ pack }) => pack.rules);

/**
 * The engine's verdict on each move for a sweep: a made-up drop, the first legal move as the
 * best, and the game's next move as the expected reply.
 */
function verdicts(moves: string[]): MoveInput["eval"][] {
  const chess = new Chess();
  return moves.map((m, i) => {
    const best = chess.moves({ verbose: true })[0];
    chess.move(m);
    const reply = moves[i + 1];
    return best ? { before: 0, after: -200, best: best.lan, ...(reply ? { reply } : {}) } : null;
  });
}

describe("every rule on every move of the seeded random games", () => {
  for (const withEngine of [false, true]) {
    it(withEngine ? "with an engine" : "without an engine", () => {
      const fired = new Map<string, number>();
      for (const game of RANDOM_GAMES) {
        const evals = withEngine ? verdicts(game.moves) : game.moves.map(() => null);
        for (const facts of gameFacts(STANDARD_START, game.moves, evals)) {
          for (const rule of rules) {
            const result = rule.evaluate(facts);
            if (!withEngine && rule.needsEngine) expect(result.outcome).toBe("skipped");
            if (result.outcome === "fires") fired.set(rule.id, (fired.get(rule.id) ?? 0) + 1);
          }
        }
      }
      // Each rule the sweep can reach fires at least once, so its `fires` path ran too.
      const reachable = rules.filter((r) => withEngine || !r.needsEngine).map((r) => r.id);
      expect(reachable.filter((id) => !fired.has(id))).toEqual([]);
    });
  }
});

/** The pack's `hanging` def, as a measure: how many pieces, and which (a digest of their squares). */
function hangingMeasure() {
  const material = packs.find(({ file }) => file === "material.yaml")?.pack.source;
  if (!material) throw new Error("no material pack");
  const digest = "sum(hanging(pos, me).map(s, (file(s) + 8 * rank(s) + 1) * (file(s) + 8 * rank(s) + 1)))";
  const [feature] = loadPack(
    JSON.stringify({
      pack: "test/hanging",
      version: 1,
      primitives: "chess-teacher/primitives@4",
      defs: material.defs,
      features: [
        {
          id: "hanging",
          principle: "hanging",
          unit: 1,
          measure: `size(hanging(pos, me)) * 1000000 + ${digest}`,
          examples: [{ fen: STANDARD_START, side: "w", expect: 0 }],
        },
      ],
    }),
  ).features;
  if (!feature) throw new Error("no feature");
  return feature;
}

describe.each(POSITION_SETS)("$name", ({ fens }) => {
  it("give the same hanging pieces from material.yaml's def and the core", () => {
    const measure = hangingMeasure();
    const mismatches: string[] = [];
    for (const fen of fens) {
      for (const side of ["w", "b"] as const) {
        const core = hanging(new Position(fen), side);
        const expected = core.length * 1000000 + core.reduce((a, s) => a + (s + 1) * (s + 1), 0);
        const ours = measure.measure(fen, side);
        if (ours !== expected) mismatches.push(`${side} ${fen}: core ${core.map(squareName).join(" ")}`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});
