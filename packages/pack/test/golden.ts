/**
 * Digests of everything the board and the features say about a position, compared with
 * `golden.json`: values recorded from the core before its board was replaced by the shared
 * one, so the swap is proven not to change a single primitive or feature output. Re-record
 * (`pnpm exec tsx packages/pack/test/record-golden.ts`) only for an intended change, and say
 * why in the PR.
 */

import { createHash } from "node:crypto";
import { join } from "node:path";
import { Game, Position, hanging, measureAll, settledBalance, type Colour } from "@chess-teacher/core";

export const GOLDEN = join(import.meta.dirname, "golden.json");

export interface GoldenRow {
  fen: string;
  board: string;
  features: string;
}

const SIDES: Colour[] = ["w", "b"];
const TYPES = ["p", "n", "b", "r", "q", "k"] as const;

const digest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/**
 * Every primitive on every square, as the core gets it: attacks in the order returned, since
 * the claims name the first target a piece attacks.
 */
function boardDump(fen: string): unknown {
  const pos = new Position(fen);
  const squares = Array.from({ length: 64 }, (_, s) => {
    const p = pos.pieceAt(s);
    return [p && [p.color, p.type], pos.attacks(s), SIDES.map((side) => pos.attackers(side, s))];
  });
  const bySide = SIDES.map((side) => [pos.king(side), TYPES.map((t) => pos.pieces(t, side))]);
  return [pos.turn, pos.fullmoveNumber, pos.epSquare, bySide, squares];
}

/** Every feature's value and detail, the hanging pieces and the settled balance, both sides. */
function featureDump(fen: string): unknown {
  const pos = new Position(fen);
  return [
    new Game(fen).isGameOver(),
    SIDES.map((side) => [measureAll(pos, side), hanging(pos, side), settledBalance(fen, side)]),
  ];
}

export const goldenRow = (fen: string): GoldenRow => ({
  fen,
  board: digest(boardDump(fen)),
  features: digest(featureDump(fen)),
});
