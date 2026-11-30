/**
 * The board primitives of docs/spec/primitives.md: the one implementation the core and the
 * pack evaluator share.
 *
 * Squares are numbered a1 = 0 … h8 = 63 (file + 8 × rank). Attack sets are computed with
 * simple ray scanning, independent of chess.js, so that the strategic features see exactly
 * the same attackers as the original Python prototype (pinned pieces still attack; sliding
 * pieces stop at the first piece).
 */

export type Colour = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";

export interface Piece {
  type: PieceType;
  color: Colour;
}

/** Why a board refused: a FEN that isn't one, or a question an illegal position can't answer. */
export type BoardErrorCode = "invalid_fen" | "several_kings";

export class BoardError extends Error {
  constructor(
    readonly code: BoardErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BoardError";
  }
}

export const FILE_NAMES = "abcdefgh";
const PIECE_LETTERS = "pnbrqk";

export const isColour = (x: unknown): x is Colour => x === "w" || x === "b";
export const isPieceType = (x: unknown): x is PieceType =>
  typeof x === "string" && x.length === 1 && PIECE_LETTERS.includes(x);
export const isSquareName = (x: unknown): x is string => typeof x === "string" && /^[a-h][1-8]$/.test(x);

export const opposite = (c: Colour): Colour => (c === "w" ? "b" : "w");
export const fileOf = (s: number): number => s & 7;
export const rankOf = (s: number): number => s >> 3;
export const square = (file: number, rank: number): number => file + 8 * rank;
export const squareName = (s: number): string => `${FILE_NAMES[fileOf(s)]}${rankOf(s) + 1}`;
export const parseSquare = (name: string): number => name.charCodeAt(0) - 97 + 8 * (Number(name[1]) - 1);
/** The rank counted from `color`'s own first rank: 0–7, so a pawn on its starting square is on 1. */
export const relRank = (s: number, color: Colour): number => (color === "w" ? rankOf(s) : 7 - rankOf(s));

/** Material values: the king has none, since it can't be traded. */
export const VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;
const KING_STEPS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
] as const;
const ROOK_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const BISHOP_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const invalid = (fen: string, why: string): BoardError => new BoardError("invalid_fen", `${why}: "${fen}"`);

function parsePlacement(fen: string, placement: string): (Piece | null)[] {
  const squares = new Array<Piece | null>(64).fill(null);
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
        squares[square(file, rank)] = { type, color: ch === type ? "b" : "w" };
        file += 1;
        lastWasDigit = false;
      }
    }
    if (file !== 8) throw invalid(fen, `rank ${rank + 1} has ${file} squares, not 8`);
  });
  return squares;
}

/**
 * A position parsed from a FEN. Syntax is checked strictly (a FEN that isn't one throws a
 * BoardError rather than being read as some other position); chess legality is not.
 */
export class Position {
  readonly squares: readonly (Piece | null)[];
  readonly turn: Colour;
  readonly fullmoveNumber: number;
  /** En passant target square, if the FEN gives one. */
  readonly epSquare: number | null;
  /** The FEN's castling field: "-" or a subsequence of "KQkq". */
  private readonly castlingField: string;

  constructor(readonly fen: string) {
    const fields = fen.split(" ");
    if (fields.length !== 6 && fields.length !== 4)
      throw invalid(fen, "needs 6 fields (or 4, without the clocks)");
    const [placement = "", turn, castling = "", ep = "", halfmove = "0", fullmove = "1"] = fields;
    this.squares = parsePlacement(fen, placement);
    if (!isColour(turn)) throw invalid(fen, "side to move must be w or b");
    this.turn = turn;
    if (!/^(-|K?Q?k?q?)$/.test(castling) || castling === "") throw invalid(fen, "bad castling field");
    if (!/^(-|[a-h][36])$/.test(ep)) throw invalid(fen, "bad en passant field");
    if (!/^\d+$/.test(halfmove)) throw invalid(fen, "bad halfmove clock");
    if (!/^[1-9]\d*$/.test(fullmove)) throw invalid(fen, "fullmove number must be a positive integer");
    this.fullmoveNumber = Number(fullmove);
    this.castlingField = castling;
    this.epSquare = ep === "-" ? null : parseSquare(ep);
  }

  /**
   * `color`'s castling rights as the FEN states them, king side ("k") first. Rights, not
   * legality: a piece in the way or a king in check doesn't remove one.
   */
  castling(color: Colour): ("k" | "q")[] {
    const sides = ["k", "q"] as const;
    return sides.filter((side) => this.castlingField.includes(color === "w" ? side.toUpperCase() : side));
  }

  pieceAt(s: number): Piece | null {
    return this.squares[s] ?? null;
  }

  /** Squares of the given pieces, ascending (a1 → h8). */
  pieces(type: PieceType, color: Colour): number[] {
    const out: number[] = [];
    for (let s = 0; s < 64; s++) {
      const p = this.squares[s];
      if (p && p.type === type && p.color === color) out.push(s);
    }
    return out;
  }

  /** The square of `color`'s king, null if it has none. Several kings is an error. */
  king(color: Colour): number | null {
    const kings = this.pieces("k", color);
    if (kings.length > 1)
      throw new BoardError("several_kings", `${color} has ${kings.length} kings: "${this.fen}"`);
    return kings[0] ?? null;
  }

  /**
   * Squares attacked by the piece on `s` (empty if no piece), by ray: the spec's set, not in
   * its board order, because the core's claims name the first target found (S5 in
   * docs/spec/findings.md). The pack evaluator sorts them.
   */
  attacks(s: number): number[] {
    return attacksFrom(this.squares, s);
  }

  /** Squares of `color`'s pieces that attack `target`, ascending. */
  attackers(color: Colour, target: number): number[] {
    return attackersOf(this.squares, color, target);
  }
}

/**
 * Whether the kings can safely walk towards the centre: no queens, and at most 26 points of
 * pieces other than pawns, both sides together (a rook and a bishop each is 16; two rooks and
 * a bishop each is 26). The core's `king_activity` gate. Not the game's endgame (`phaseOf`):
 * a queen ending is an endgame where the king still shouldn't come out (findings.md, R19).
 */
export function kingCanActivate(pos: Position): boolean {
  if (pos.pieces("q", "w").length || pos.pieces("q", "b").length) return false;
  let pieces = 0;
  for (const p of pos.squares) if (p && p.type !== "p") pieces += VALUES[p.type];
  return pieces <= 26;
}

export type Phase = "opening" | "middlegame" | "endgame";

/** The endgame starts at this many knights, bishops, rooks and queens or fewer, both sides together. */
const ENDGAME_MAX_PIECES_LEFT = 6;
/** The opening is over at this many knights, bishops, rooks and queens or fewer, both sides together… */
const OPENING_MAX_PIECES_LEFT = 10;
/** …or when either side has fewer than this many of its own pieces, king and pawns included, on its first rank. */
const OPENING_BACK_RANK_MIN = 4;

/**
 * The game's phase (primitives.md, `phase`), from the position alone, as Lichess divides a
 * game (without its "mixedness" test): the endgame once few pieces are left; otherwise the
 * opening while it is neither sparse in pieces nor on a back rank, and the middlegame after.
 * The endgame is tested first: it wins over both.
 */
export function phaseOf(pos: Position): Phase {
  let pieces = 0;
  const backRank = { w: 0, b: 0 };
  pos.squares.forEach((p, s) => {
    if (!p) return;
    if (p.type !== "p" && p.type !== "k") pieces += 1;
    if (relRank(s, p.color) === 0) backRank[p.color] += 1;
  });
  if (pieces <= ENDGAME_MAX_PIECES_LEFT) return "endgame";
  const sparse = Math.min(backRank.w, backRank.b) < OPENING_BACK_RANK_MIN;
  return pieces <= OPENING_MAX_PIECES_LEFT || sparse ? "middlegame" : "opening";
}

/**
 * Squares attacked by the piece on `s` of a board, by ray (empty if no piece). For code that
 * plays moves on its own copy of `Position.squares`, such as the core's capture search.
 */
export function attacksFrom(squares: readonly (Piece | null)[], s: number): number[] {
  const p = squares[s];
  if (!p) return [];
  const f = fileOf(s);
  const r = rankOf(s);
  const out: number[] = [];
  const step = (df: number, dr: number) => {
    const nf = f + df;
    const nr = r + dr;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) out.push(square(nf, nr));
  };
  const slide = (dirs: readonly (readonly [number, number])[]) => {
    for (const [df, dr] of dirs) {
      let nf = f + df;
      let nr = r + dr;
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        const t = square(nf, nr);
        out.push(t);
        if (squares[t]) break;
        nf += df;
        nr += dr;
      }
    }
  };
  switch (p.type) {
    case "p": {
      const dr = p.color === "w" ? 1 : -1;
      step(-1, dr);
      step(1, dr);
      break;
    }
    case "n":
      for (const [df, dr] of KNIGHT_STEPS) step(df, dr);
      break;
    case "k":
      for (const [df, dr] of KING_STEPS) step(df, dr);
      break;
    case "b":
      slide(BISHOP_DIRS);
      break;
    case "r":
      slide(ROOK_DIRS);
      break;
    case "q":
      slide(ROOK_DIRS);
      slide(BISHOP_DIRS);
      break;
  }
  return out;
}

/** Squares of `color`'s pieces that attack `target` on a board, ascending. */
export function attackersOf(squares: readonly (Piece | null)[], color: Colour, target: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    const p = squares[s];
    if (p && p.color === color && attacksFrom(squares, s).includes(target)) out.push(s);
  }
  return out;
}
