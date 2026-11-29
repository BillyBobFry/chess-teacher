/**
 * The board primitives of docs/spec/primitives.md, implemented from the spec alone.
 *
 * Deliberately independent of packages/core: the conformance tests compare the two, so a
 * shared implementation would hide exactly the disagreements they exist to find.
 */

import { PackError } from "./errors.ts";

export type Side = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";

export interface Piece {
  side: Side;
  type: PieceType;
}

const FILES = "abcdefgh";
const PIECE_LETTERS = "pnbrqk";

export const isSide = (x: unknown): x is Side => x === "w" || x === "b";
export const isPieceType = (x: unknown): x is PieceType =>
  typeof x === "string" && x.length === 1 && PIECE_LETTERS.includes(x);
export const isSquare = (x: unknown): x is string => typeof x === "string" && /^[a-h][1-8]$/.test(x);

const index = (file: number, rank: number): number => file + 8 * rank;
const nameOf = (i: number): string => `${FILES[i & 7]}${(i >> 3) + 1}`;
const indexOf = (sq: string): number => FILES.indexOf(sq.charAt(0)) + 8 * (Number(sq.charAt(1)) - 1);

/** 0 for the a-file … 7 for the h-file. */
export const fileOf = (sq: string): number => indexOf(sq) & 7;
/** 0 for the first rank … 7 for the eighth. */
export const rankOf = (sq: string): number => indexOf(sq) >> 3;

const KNIGHT = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;
const KING = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
] as const;
const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const invalid = (fen: string, why: string): PackError => new PackError("invalid_fen", `${why}: "${fen}"`);

function parsePlacement(fen: string, placement: string): (Piece | null)[] {
  const squares: (Piece | null)[] = new Array<Piece | null>(64).fill(null);
  const ranks = placement.split("/");
  if (ranks.length !== 8) throw invalid(fen, "placement needs 8 ranks");
  ranks.forEach((row, i) => {
    const rank = 7 - i;
    let file = 0;
    let lastWasDigit = false;
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") {
        if (lastWasDigit) throw invalid(fen, "two digits in a row");
        file += Number(ch);
        lastWasDigit = true;
      } else {
        const type = ch.toLowerCase();
        if (!isPieceType(type)) throw invalid(fen, `unknown piece letter ${ch}`);
        if (file > 7) throw invalid(fen, `rank ${rank + 1} has more than 8 squares`);
        squares[index(file, rank)] = { side: ch === type ? "b" : "w", type };
        file += 1;
        lastWasDigit = false;
      }
    }
    if (file !== 8) throw invalid(fen, `rank ${rank + 1} has ${file} squares, not 8`);
  });
  return squares;
}

/** A position parsed from a FEN. Syntax is checked strictly; chess legality is not. */
export class Position {
  private readonly squares: readonly (Piece | null)[];
  readonly turn: Side;
  readonly fullmove: number;

  constructor(readonly fen: string) {
    const fields = fen.split(" ");
    if (fields.length !== 6 && fields.length !== 4)
      throw invalid(fen, "needs 6 fields (or 4, without the clocks)");
    const [placement = "", turn, castling = "", ep = "", halfmove = "0", fullmove = "1"] = fields;
    this.squares = parsePlacement(fen, placement);
    if (!isSide(turn)) throw invalid(fen, "side to move must be w or b");
    this.turn = turn;
    if (!/^(-|K?Q?k?q?)$/.test(castling) || castling === "") throw invalid(fen, "bad castling field");
    if (!/^(-|[a-h][36])$/.test(ep)) throw invalid(fen, "bad en passant field");
    if (!/^\d+$/.test(halfmove)) throw invalid(fen, "bad halfmove clock");
    if (!/^[1-9]\d*$/.test(fullmove)) throw invalid(fen, "fullmove number must be a positive integer");
    this.fullmove = Number(fullmove);
  }

  pieceAt(sq: string): Piece | null {
    return this.squares[indexOf(sq)] ?? null;
  }

  /** Squares holding `side`'s pieces of `type`, a1, b1 … h8. */
  pieces(side: Side, type: PieceType): string[] {
    const out: string[] = [];
    this.squares.forEach((p, i) => {
      if (p && p.side === side && p.type === type) out.push(nameOf(i));
    });
    return out;
  }

  /** The square of `side`'s king, null if it has none. Several kings is an error. */
  king(side: Side): string | null {
    const kings = this.pieces(side, "k");
    if (kings.length > 1) throw new PackError("eval_error", `${side} has ${kings.length} kings`);
    return kings[0] ?? null;
  }

  /** Squares the piece on `sq` attacks, a1 … h8; empty if the square is empty. */
  attacks(sq: string): string[] {
    return this.attackIndices(indexOf(sq))
      .sort((a, b) => a - b)
      .map(nameOf);
  }

  /** Squares of `side`'s pieces that attack `sq`, a1 … h8. */
  attackers(sq: string, side: Side): string[] {
    const target = indexOf(sq);
    const out: string[] = [];
    this.squares.forEach((p, i) => {
      if (p && p.side === side && this.attackIndices(i).includes(target)) out.push(nameOf(i));
    });
    return out;
  }

  private attackIndices(from: number): number[] {
    const p = this.squares[from];
    if (!p) return [];
    const f = from & 7;
    const r = from >> 3;
    const onBoard = (nf: number, nr: number) => nf >= 0 && nf < 8 && nr >= 0 && nr < 8;
    const out: number[] = [];
    const leap = (steps: readonly (readonly [number, number])[]) => {
      for (const [df, dr] of steps) if (onBoard(f + df, r + dr)) out.push(index(f + df, r + dr));
    };
    const slide = (dirs: readonly (readonly [number, number])[]) => {
      for (const [df, dr] of dirs) {
        for (let nf = f + df, nr = r + dr; onBoard(nf, nr); nf += df, nr += dr) {
          out.push(index(nf, nr));
          if (this.squares[index(nf, nr)]) break;
        }
      }
    };
    switch (p.type) {
      case "p": {
        const forward = p.side === "w" ? 1 : -1;
        leap([
          [-1, forward],
          [1, forward],
        ]);
        break;
      }
      case "n":
        leap(KNIGHT);
        break;
      case "k":
        leap(KING);
        break;
      case "b":
        slide(DIAGONAL);
        break;
      case "r":
        slide(ORTHOGONAL);
        break;
      case "q":
        slide(ORTHOGONAL);
        slide(DIAGONAL);
        break;
    }
    return out;
  }
}
