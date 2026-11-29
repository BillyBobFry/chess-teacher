/**
 * The board the core measures: the shared board of `@chess-teacher/board`, which implements
 * docs/spec/primitives.md for the core and the pack evaluator alike, and what only the core
 * needs on top of it: piece values, captures for the quiescence search, insufficient material.
 */

import {
  attackersOf,
  attacksFrom,
  fileOf,
  opposite,
  rankOf,
  type Colour,
  type Piece,
  type PieceType,
  type Position,
} from "@chess-teacher/board";

// The shared board is part of the core's public API: the apps and tools get it from here.
export {
  BoardError,
  FILE_NAMES,
  Position,
  fileOf,
  opposite,
  parseSquare,
  rankOf,
  square,
  squareName,
  type BoardErrorCode,
  type Colour,
  type Piece,
  type PieceType,
} from "@chess-teacher/board";

export const VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Negate without producing −0 (which would compare unequal to 0 in deep equality). */
export const neg = (x: number): number => (x === 0 ? 0 : -x);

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

// --------------------------------------------------------------------------- captures

export interface Capture {
  from: number;
  to: number;
  /** Square of the captured piece (differs from `to` for en passant). */
  victimSquare: number;
  victim: PieceType;
  attacker: PieceType;
  promotion?: PieceType;
}

const PROMOTIONS: PieceType[] = ["q", "r", "b", "n"];

/** Legal captures for the side to move (including en passant and capture-promotions). */
export function legalCaptures(squares: (Piece | null)[], turn: Colour, epSquare: number | null): Capture[] {
  const out: Capture[] = [];
  const enemy = opposite(turn);
  for (let s = 0; s < 64; s++) {
    const p = squares[s];
    if (!p || p.color !== turn) continue;
    for (const t of attacksFrom(squares, s)) {
      const target = squares[t];
      if (target && target.color === enemy && target.type !== "k") {
        const lastRank = p.type === "p" && (rankOf(t) === 7 || rankOf(t) === 0);
        for (const promotion of lastRank ? PROMOTIONS : [undefined]) {
          out.push({
            from: s,
            to: t,
            victimSquare: t,
            victim: target.type,
            attacker: p.type,
            ...(promotion ? { promotion } : {}),
          });
        }
      } else if (p.type === "p" && t === epSquare && !target) {
        const victimSquare = turn === "w" ? t - 8 : t + 8;
        if (squares[victimSquare]?.type === "p") {
          out.push({ from: s, to: t, victimSquare, victim: "p", attacker: "p" });
        }
      }
    }
  }
  return out.filter((c) => {
    const undo = makeCapture(squares, c);
    const king = squares.findIndex((q) => q?.type === "k" && q.color === turn);
    const legal = king === -1 || attackersOf(squares, enemy, king).length === 0;
    undo();
    return legal;
  });
}

/** Play a capture on a board in place; returns a function that undoes it. */
export function makeCapture(squares: (Piece | null)[], c: Capture): () => void {
  const mover = squares[c.from]!;
  const victim = squares[c.victimSquare]!;
  squares[c.victimSquare] = null;
  squares[c.to] = c.promotion ? { type: c.promotion, color: mover.color } : mover;
  squares[c.from] = null;
  return () => {
    squares[c.from] = mover;
    squares[c.to] = null;
    squares[c.victimSquare] = victim;
  };
}
