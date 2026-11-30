/**
 * The board the core measures: the shared board of `@chess-teacher/board`, which implements
 * docs/spec/primitives.md for the core and the pack evaluator alike (the settled balance's
 * capture search included), and what only the core needs on top of it: insufficient material.
 */

import { fileOf, rankOf, type Colour, type Piece, type Position } from "@chess-teacher/board";

// The shared board is part of the core's public API: the apps and tools get it from here.
export {
  BoardError,
  FILE_NAMES,
  Position,
  VALUES,
  fileOf,
  kingCanActivate,
  legalCaptures,
  makeCapture,
  material,
  neg,
  opposite,
  parseSquare,
  rankOf,
  settledBalance,
  square,
  squareName,
  type BoardErrorCode,
  type Capture,
  type Colour,
  type Piece,
  type PieceType,
} from "@chess-teacher/board";

/** Insufficient material for `color` to ever checkmate (python-chess rules). */
export function hasInsufficientMaterial(pos: Position, color: Colour): boolean {
  const own = pos.squares.filter((p): p is Piece => !!p && p.color === color);
  if (own.some((p) => p.type === "p" || p.type === "r" || p.type === "q")) return false;
  if (own.some((p) => p.type === "n")) {
    const theirs = pos.squares.filter((p) => p && p.color !== color && p.type !== "k" && p.type !== "q");
    return own.length <= 2 && theirs.length === 0;
  }
  if (own.some((p) => p.type === "b")) {
    const bishops: number[] = [];
    for (let s = 0; s < 64; s++) if (pos.squares[s]?.type === "b") bishops.push(s);
    const dark = (s: number) => (fileOf(s) + rankOf(s)) % 2 === 0;
    const sameColour = bishops.every(dark) || bishops.every((s) => !dark(s));
    const anyPawnsOrKnights = pos.squares.some((p) => p && (p.type === "p" || p.type === "n"));
    return sameColour && !anyPawnsOrKnights;
  }
  return true;
}
