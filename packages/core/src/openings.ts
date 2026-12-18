/**
 * The opening a game played, and where it left the opening book, from Lichess's table of named
 * openings (`data/openings`, recorded into `openings-data.ts`). Positions are matched, not move
 * orders, so a game that transposes into a named line finds its name.
 */

import { Chess } from "chess.js";
import { isStandardStart, positionKey, uciParts } from "./game.ts";

/** A named opening a game reached: the deepest one in its first moves. */
export interface Opening {
  eco: string;
  name: string;
  /** Moves (plies) played to reach it. */
  plies: number;
}

/** Where a game first left the opening book. */
export interface BookExit {
  /** The move that left it, as an index into the game's moves. */
  ply: number;
  /** In SAN, the book's moves there instead, those more named lines go through first: at most 3. */
  continuations: string[];
}

interface BookPosition {
  /** How many named lines pass through it. */
  lines: number;
  named: { eco: string; name: string } | null;
}

/** The positions of every named line, by `positionKey`. Load it with `loadOpeningBook`. */
export interface OpeningBook {
  positions: ReadonlyMap<string, BookPosition>;
  /** The most moves of any named line: no game finds a named position after it. */
  maxPlies: number;
}

/** A game leaves the book within this many moves, or isn't said to leave it. */
export const BOOK_EXIT_PLIES = 20;
const CONTINUATIONS = 3;

let loading: Promise<OpeningBook> | null = null;

/** The opening book, loaded on first use: the table is large, so it's only fetched when needed. */
export function loadOpeningBook(): Promise<OpeningBook> {
  if (loading) return loading;
  loading = import("./openings-data.ts").then(({ OPENING_MAX_PLIES, OPENING_POSITIONS }) => {
    const positions = new Map<string, BookPosition>();
    for (const entry of OPENING_POSITIONS) {
      const [key = "", lines = "0", eco, name] = entry.split("\t");
      positions.set(key, { lines: Number(lines), named: eco && name ? { eco, name } : null });
    }
    return { positions, maxPlies: OPENING_MAX_PLIES };
  });
  // A failed load (the chunk didn't arrive) isn't kept, so the next call tries again.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/**
 * Whether a game from `startFen` stands in the book at `fen`: a position on a named line. Only a
 * game from the standard start can be; one set up from a position has no book.
 */
export const inBook = (book: OpeningBook, startFen: string, fen: string): boolean =>
  isStandardStart(startFen) && book.positions.has(positionKey(fen));

/**
 * Whether a game from `startFen` has left the book: one of its moves reached a position on no
 * named line, at any ply, even where the book ran out, though a later move came back to one. A
 * game set up from another position was never in it.
 */
export function leftBook(book: OpeningBook, startFen: string, moves: readonly string[]): boolean {
  if (!isStandardStart(startFen)) return true;
  const chess = new Chess(startFen);
  return moves.some((uci) => {
    chess.move(uciParts(uci));
    return !book.positions.has(positionKey(chess.fen()));
  });
}

/**
 * The last named position the game reaches in its first moves (as many as the longest named line
 * has), or null: the deepest named line it followed, by any move order.
 */
export function identifyOpening(
  book: OpeningBook,
  startFen: string,
  moves: readonly string[],
): Opening | null {
  if (!isStandardStart(startFen)) return null;
  const chess = new Chess(startFen);
  let found: Opening | null = null;
  for (const [i, uci] of moves.slice(0, book.maxPlies).entries()) {
    chess.move(uciParts(uci));
    const named = book.positions.get(positionKey(chess.fen()))?.named;
    if (named) found = { ...named, plies: i + 1 };
  }
  return found;
}

/**
 * The first move, in the game's first `BOOK_EXIT_PLIES`, that goes from a book position to one
 * that isn't, with the book's moves there instead. Null when the game stays in the book that
 * long, didn't start from the standard position, or played on past where every named line ends
 * (the book ran out; it wasn't left).
 */
export function bookExit(book: OpeningBook, startFen: string, moves: readonly string[]): BookExit | null {
  if (!isStandardStart(startFen)) return null;
  const chess = new Chess(startFen);
  if (!book.positions.has(positionKey(chess.fen()))) return null;
  for (const [ply, uci] of moves.slice(0, BOOK_EXIT_PLIES).entries()) {
    const before = chess.fen();
    chess.move(uciParts(uci));
    if (book.positions.has(positionKey(chess.fen()))) continue;
    const continuations = bookMoves(book, before);
    return continuations.length > 0 ? { ply, continuations } : null;
  }
  return null;
}

/** The moves from a position to a book position, those more named lines go through first. */
function bookMoves(book: OpeningBook, fen: string): string[] {
  const chess = new Chess(fen);
  return chess
    .moves({ verbose: true })
    .map((move) => ({ san: move.san, lines: book.positions.get(positionKey(move.after))?.lines ?? 0 }))
    .filter(({ lines }) => lines > 0)
    .sort((a, b) => b.lines - a.lines)
    .slice(0, CONTINUATIONS)
    .map(({ san }) => san);
}
