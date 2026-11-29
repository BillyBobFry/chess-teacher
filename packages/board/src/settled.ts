/**
 * The settled material balance (`settled_balance` in docs/spec/primitives.md): a capture-only
 * search, so that a position in the middle of an exchange isn't mistaken for one side being a
 * piece up. It lives in the board, not in a pack, because packs can't search: the core and
 * the pack evaluator both call this one implementation.
 *
 * Captures only: no quiet moves, no castling, no checkmate. What counts as a capture is in
 * `legalCaptures`; findings S6 to S9 in docs/spec/findings.md say where that is a choice.
 */

import {
  Position,
  VALUES,
  attackersOf,
  attacksFrom,
  opposite,
  rankOf,
  type Colour,
  type Piece,
  type PieceType,
} from "./board.ts";

/** Negate without producing −0 (which would compare unequal to 0 in deep equality). */
export const neg = (x: number): number => (x === 0 ? 0 : -x);

/** `color`'s material in pawns, by `VALUES`. */
export function material(pos: Position, color: Colour): number {
  let total = 0;
  for (const p of pos.squares) if (p && p.color === color) total += VALUES[p.type];
  return total;
}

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

/**
 * Material balance for `color` after pending captures are resolved: the minimax value of the
 * capture-only tree to `depth` plies, where the side to move may always stand pat.
 */
export function settledBalance(fen: string, color: Colour, depth = 6): number {
  const pos = new Position(fen);
  const squares = [...pos.squares];
  const mat: Record<Colour, number> = { w: material(pos, "w"), b: material(pos, "b") };
  const q = (turn: Colour, ep: number | null, alpha: number, beta: number, d: number): number => {
    const stand = mat[turn] - mat[opposite(turn)];
    if (d === 0 || stand >= beta) return stand;
    alpha = Math.max(alpha, stand);
    const captures = legalCaptures(squares, turn, ep)
      .map((c) => ({ c, key: VALUES[c.victim] * 10 - VALUES[c.attacker] }))
      .sort((a, b) => b.key - a.key);
    for (const { c } of captures) {
      const gained = VALUES[c.victim];
      const promoted = c.promotion ? VALUES[c.promotion] - VALUES.p : 0;
      const undo = makeCapture(squares, c);
      mat[opposite(turn)] -= gained;
      mat[turn] += promoted;
      const score = neg(q(opposite(turn), null, neg(beta), neg(alpha), d - 1));
      mat[opposite(turn)] += gained;
      mat[turn] -= promoted;
      undo();
      if (score >= beta) return score;
      alpha = Math.max(alpha, score);
    }
    return alpha;
  };
  const result = q(pos.turn, pos.epSquare, -1000, 1000, depth);
  return pos.turn === color ? result : neg(result);
}
