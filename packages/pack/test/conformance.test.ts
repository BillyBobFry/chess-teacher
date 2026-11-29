/**
 * Every example in every pack must give its expected value (a) from the pack evaluator and
 * (b) from the core's existing measure, where the core has one. A disagreement is a finding
 * (docs/spec/findings.md), recorded in KNOWN_FINDINGS rather than fudged on either side.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { Position as CorePosition, squareName, type Colour } from "@chess-teacher/core";
import { PackError, Position } from "../src/index.ts";
import { CORE, KNOWN_FINDINGS, packs } from "./packs.ts";

const FIXTURES = join(import.meta.dirname, "..", "..", "..", "tools", "sim", "fixtures", "features.json");
const recordedFens = (JSON.parse(readFileSync(FIXTURES, "utf8")) as { fen: string }[]).map((r) => r.fen);

/** mulberry32: a seeded generator, so the random games are the same on every run. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Positions from random games that prefer captures and always promote when they can (to a
 * random piece), to reach the endgames, extra bishops and extra rooks recorded games rarely do.
 */
function randomGameFens(games: number, plies: number): string[] {
  const next = random(20261129);
  const fens: string[] = [];
  for (let g = 0; g < games; g++) {
    const chess = new Chess();
    for (let i = 0; i < plies && !chess.isGameOver(); i++) {
      const moves = chess.moves({ verbose: true });
      const promotions = moves.filter((m) => m.promotion);
      const captures = moves.filter((m) => m.captured);
      const pool = promotions.length ? promotions : captures.length && next() < 0.6 ? captures : moves;
      const move = pool[Math.floor(next() * pool.length)];
      if (!move) break;
      chess.move(move);
      fens.push(chess.fen());
    }
  }
  return fens;
}

const positions: [string, string[]][] = [
  [`the recorded positions (${recordedFens.length})`, recordedFens],
  ["positions from seeded random games", randomGameFens(40, 120)],
];

function packError(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof PackError) return err.code;
    throw err;
  }
}

for (const { file, pack } of packs) {
  describe(`packs/${file}`, () => {
    for (const feature of pack.features) {
      describe(feature.id, () => {
        for (const ex of feature.examples) {
          const label = `${ex.side} ${ex.fen}`;
          it(`pack gives the expected value: ${label}`, () => {
            if (typeof ex.expect === "number") expect(feature.measure(ex.fen, ex.side)).toBe(ex.expect);
            else expect(packError(() => feature.measure(ex.fen, ex.side))).toBe(ex.expect.error);
          });

          const core = CORE[feature.id];
          if (!core) continue;
          const known = KNOWN_FINDINGS[`${feature.id} ${label}`];
          if (known) {
            it(`core differs, finding ${known.finding}: ${label}`, () => {
              expect(core(ex.fen, ex.side)).toBe(known.core);
            });
          } else {
            it(`core agrees: ${label}`, () => {
              if (typeof ex.expect !== "number") expect.fail(`core has no error for ${ex.expect.error}`);
              expect(core(ex.fen, ex.side)).toBe(ex.expect);
            });
          }
        }
      });
    }
  });
}

it("every known finding is still an example in a pack", () => {
  const labels = packs.flatMap(({ pack }) =>
    pack.features.flatMap((f) => f.examples.map((ex) => `${f.id} ${ex.side} ${ex.fen}`)),
  );
  expect(Object.keys(KNOWN_FINDINGS).filter((k) => !labels.includes(k))).toEqual([]);
});

describe.each(positions)("%s", (_, fens) => {
  it("give the same feature values from the pack and the core", () => {
    const mismatches: string[] = [];
    for (const { pack } of packs) {
      for (const feature of pack.features) {
        const core = CORE[feature.id];
        if (!core) continue;
        for (const fen of fens) {
          for (const side of ["w", "b"] as const) {
            const ours = feature.measure(fen, side);
            const theirs = core(fen, side);
            if (ours !== theirs)
              mismatches.push(`${feature.id} ${side} ${fen}: pack ${ours}, core ${theirs}`);
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("give the same primitives from the pack's board and the core's", () => {
    const mismatches: string[] = [];
    const differ = (fen: string, what: string, ours: unknown, theirs: unknown) => {
      if (JSON.stringify(ours) !== JSON.stringify(theirs)) {
        mismatches.push(`${fen} ${what}: pack ${JSON.stringify(ours)}, core ${JSON.stringify(theirs)}`);
      }
    };
    for (const fen of fens) {
      const ours = new Position(fen);
      const theirs = new CorePosition(fen);
      differ(fen, "fullmove", ours.fullmove, theirs.fullmoveNumber);
      for (const side of ["w", "b"] as Colour[]) {
        const k = theirs.king(side);
        differ(fen, `king ${side}`, ours.king(side), k === null ? null : squareName(k));
        for (const type of ["p", "n", "b", "r", "q", "k"] as const) {
          differ(
            fen,
            `pieces ${side}${type}`,
            ours.pieces(side, type),
            theirs.pieces(type, side).map(squareName),
          );
        }
      }
      for (let s = 0; s < 64; s++) {
        const sq = squareName(s);
        const p = theirs.pieceAt(s);
        differ(fen, `piece_at ${sq}`, ours.pieceAt(sq), p && { side: p.color, type: p.type });
        // The core lists attacks in ray order; the spec lists them a1 … h8.
        differ(
          fen,
          `attacks ${sq}`,
          ours.attacks(sq),
          [...theirs.attacks(s)].sort((a, b) => a - b).map(squareName),
        );
        for (const side of ["w", "b"] as Colour[]) {
          differ(
            fen,
            `attackers ${sq} ${side}`,
            ours.attackers(sq, side),
            theirs.attackers(side, s).map(squareName),
          );
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});
