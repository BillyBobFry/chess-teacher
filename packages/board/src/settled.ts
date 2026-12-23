/**
 * The settled material balance (`settled_balance` in docs/spec/primitives.md): a capture-only
 * search, so that a position in the middle of an exchange isn't mistaken for one side being a
 * piece up. It lives in the board, not in a pack, because packs can't search: the core and
 * the pack evaluator both call this one implementation.
 *
 * Captures only: no quiet moves, no castling, no checkmate. What counts as a capture is in
 * `legalCaptures`; S10, S11 and F4 in docs/spec/findings.md say where that is a choice.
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
 * The capture-only minimax over one position's board: `value` is the balance for the side to
 * move of what is on `squares` now, `depth` plies deep, where that side may always stand pat.
 * It is exact inside the window (`alpha`, `beta`), and a bound on the right side of it outside.
 */
function captureSearch(pos: Position) {
  const squares = [...pos.squares];
  const mat: Record<Colour, number> = { w: material(pos, "w"), b: material(pos, "b") };
  /** Play a capture for `turn`, material included; returns a function that undoes it. */
  const play = (turn: Colour, c: Capture): (() => void) => {
    const gained = VALUES[c.victim];
    const promoted = c.promotion ? VALUES[c.promotion] - VALUES.p : 0;
    const undo = makeCapture(squares, c);
    mat[opposite(turn)] -= gained;
    mat[turn] += promoted;
    return () => {
      mat[opposite(turn)] += gained;
      mat[turn] -= promoted;
      undo();
    };
  };
  const value = (turn: Colour, ep: number | null, alpha: number, beta: number, d: number): number => {
    const stand = mat[turn] - mat[opposite(turn)];
    if (d === 0 || stand >= beta) return stand;
    alpha = Math.max(alpha, stand);
    const captures = legalCaptures(squares, turn, ep)
      .map((c) => ({ c, key: VALUES[c.victim] * 10 - VALUES[c.attacker] }))
      .sort((a, b) => b.key - a.key);
    for (const { c } of captures) {
      const undo = play(turn, c);
      const score = neg(value(opposite(turn), null, neg(beta), neg(alpha), d - 1));
      undo();
      if (score >= beta) return score;
      alpha = Math.max(alpha, score);
    }
    return alpha;
  };
  return { squares, play, value };
}

/** How many plies of captures the settled balance looks at. */
const SETTLED_DEPTH = 6;

/**
 * Material balance for `color` after pending captures are resolved: the minimax value of the
 * capture-only tree to `depth` plies, where the side to move may always stand pat.
 */
export function settledBalance(fen: string, color: Colour, depth = SETTLED_DEPTH): number {
  const pos = new Position(fen);
  const result = captureSearch(pos).value(pos.turn, pos.epSquare, -1000, 1000, depth);
  return pos.turn === color ? result : neg(result);
}

/**
 * Squares of `color`'s pieces, ascending, that the side to move has a legal capture of, whatever
 * it leads to (`capturable` in docs/spec/primitives.md). Empty when `color` is to move.
 */
export function capturable(fen: string, color: Colour): number[] {
  const pos = new Position(fen);
  if (pos.turn === color) return [];
  const victims = legalCaptures([...pos.squares], pos.turn, pos.epSquare).map((c) => c.victimSquare);
  return [...new Set(victims)].sort((a, b) => a - b);
}

/**
 * Squares of `color`'s pieces, ascending, that the side to move can win with one capture and so
 * bring `color`'s settled balance under `below` (`settled_losses` in docs/spec/primitives.md):
 * the capture is legal, nothing can legally take back or what took is worth less than what it
 * took, and `color`'s best captures after it still leave it under `below`. Empty when `color` is
 * to move: only the side to move captures first.
 */
export function settledLosses(fen: string, color: Colour, below: number): number[] {
  const pos = new Position(fen);
  if (pos.turn === color) return [];
  const { squares, play, value } = captureSearch(pos);
  const lost = new Set<number>();
  for (const c of legalCaptures(squares, pos.turn, pos.epSquare)) {
    if (lost.has(c.victimSquare)) continue;
    const undo = play(pos.turn, c);
    const wins =
      VALUES[c.attacker] < VALUES[c.victim] ||
      !legalCaptures(squares, color, null).some((back) => back.to === c.to);
    // Balances are whole, so the window only has to tell `below - 1` from `below`.
    if (wins && value(color, null, below - 1, below, SETTLED_DEPTH - 1) < below) lost.add(c.victimSquare);
    undo();
  }
  return [...lost].sort((a, b) => a - b);
}
