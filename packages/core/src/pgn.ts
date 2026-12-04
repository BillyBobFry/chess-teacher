/**
 * Reading games pasted as PGN, the text chess sites export. Tolerant of what real exports
 * hold (comments and clocks, NAGs, side lines, Windows line endings, missing headers), and of
 * a paste of several games: one that can't be read is reported, and the rest still are.
 */

import { Chess } from "chess.js";
import type { Colour } from "./board.ts";
import { STANDARD_START, isGameFen } from "./game.ts";

/** The most a paste may hold: enough for a session's worth of games, small enough to analyse. */
export const PGN_LIMITS = { games: 50, characters: 1_000_000 } as const;

/** The headers kept from a game: who played, how it ended, and where and when. */
export const PGN_HEADERS = [
  "Event",
  "Site",
  "Date",
  "White",
  "Black",
  "Result",
  "WhiteElo",
  "BlackElo",
  "Termination",
] as const;
export type PgnHeaderName = (typeof PGN_HEADERS)[number];
export type PgnHeaders = Partial<Record<PgnHeaderName, string>>;

/** Why a game in the paste can't be read. */
export type PgnProblem =
  /** Its [FEN] isn't a position a game can be in. */
  | { kind: "bad_start" }
  /** A chess variant (Chess960, Crazyhouse...): only standard chess is taught. */
  | { kind: "variant"; variant: string }
  | { kind: "no_moves" }
  /** The first move that isn't legal, or isn't a move at all, as written. */
  | { kind: "illegal_move"; moveNumber: number; colour: Colour; san: string };

export type PgnGame =
  | { ok: true; headers: PgnHeaders; startFen: string; /** UCI. */ moves: string[] }
  | { ok: false; headers: PgnHeaders; problem: PgnProblem };

export type PgnParse =
  | { kind: "games"; games: PgnGame[] }
  /** Nothing that looks like a game. */
  | { kind: "empty" }
  | { kind: "too_long" }
  | { kind: "too_many"; count: number };

/** A game as written: its headers (all of them) and its main line's moves in SAN. */
interface RawGame {
  headers: Map<string, string>;
  sans: string[];
  result: string | null;
}

const RESULT = /^(1-0|0-1|1\/2-1\/2|½-½|\*)$/;
const HEADER = /\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/y;
/** A line that starts with a header: where a comment left open ends. */
const HEADER_LINE = /\n\[\s*[A-Za-z0-9_]+\s+"/;
const WORD = /[^\s{}()[\];]+/y;
const VARIANTS_OF_STANDARD = /^(standard|from position)$/i;

/** Splits the text into games, keeping only the main line's moves. */
function rawGames(text: string): RawGame[] {
  const games: RawGame[] = [];
  let current: RawGame = { headers: new Map(), sans: [], result: null };
  const flush = () => {
    if (current.headers.size > 0 || current.sans.length > 0) games.push(current);
    current = { headers: new Map(), sans: [], result: null };
  };
  const ended = () => current.result !== null || current.sans.length > 0;

  let depth = 0;
  let i = 0;
  const skipTo = (end: string) => {
    const at = text.indexOf(end, i);
    i = at === -1 ? text.length : at + end.length;
  };
  while (i < text.length) {
    const c = text.charAt(i);
    const lineStart = i === 0 || text.charAt(i - 1) === "\n";
    if (/\s/.test(c)) {
      i += 1;
    } else if (c === "{") {
      // A comment left open ends at the next line of headers, not with the paste: the games
      // after it still read.
      const close = text.indexOf("}", i);
      const end = close === -1 ? text.length : close;
      const header = text.slice(i, end).search(HEADER_LINE);
      i = header !== -1 ? i + header + 1 : end + 1;
    } else if (c === ";" || (c === "%" && lineStart)) {
      skipTo("\n");
    } else if (c === "(") {
      depth += 1;
      i += 1;
    } else if (c === ")") {
      depth = Math.max(0, depth - 1);
      i += 1;
    } else if (c === "[") {
      HEADER.lastIndex = i;
      const header = HEADER.exec(text);
      if (!header) {
        i += 1;
        continue;
      }
      i = HEADER.lastIndex;
      // A header ends any side line left open, and starts a new game after one with moves.
      depth = 0;
      if (ended()) flush();
      const [, name = "", value = ""] = header;
      current.headers.set(name, value.replace(/\\(.)/g, "$1"));
    } else {
      WORD.lastIndex = i;
      const word = WORD.exec(text)?.[0] ?? c;
      i += word.length;
      if (depth > 0) continue;
      if (RESULT.test(word)) {
        current.result = word === "½-½" ? "1/2-1/2" : word;
        continue;
      }
      const san = word.replace(/^\d+\.+/, "");
      // Move numbers, NAGs ($4), annotations standing alone (!?, +-) and "e.p." are not moves.
      if (san === "" || san === "e.p." || !/^([A-Za-z]|0-0|--)/.test(san)) continue;
      if (current.result !== null) flush();
      current.sans.push(san);
    }
  }
  flush();
  return games;
}

const keptHeaders = (raw: RawGame): PgnHeaders => {
  const headers: PgnHeaders = {};
  for (const name of PGN_HEADERS) {
    const value = raw.headers.get(name);
    if (value !== undefined) headers[name] = value;
  }
  if (headers.Result === undefined && raw.result !== null) headers.Result = raw.result;
  return headers;
};

/** SAN as exports write it, as chess.js reads it: castling with O, no annotation marks. */
const cleanSan = (san: string): string =>
  san
    .replace(/^0-0-0/, "O-O-O")
    .replace(/^0-0/, "O-O")
    .replace(/[!?]+$/, "");

/** A FEN with its move counters, which some exports leave off. */
const fullFen = (fen: string): string => {
  const fields = fen.trim().split(/\s+/);
  return fields.length === 4 ? `${fields.join(" ")} 0 1` : fields.join(" ");
};

function readGame(raw: RawGame): PgnGame {
  const headers = keptHeaders(raw);
  const variant = raw.headers.get("Variant");
  if (variant !== undefined && !VARIANTS_OF_STANDARD.test(variant.trim()))
    return { ok: false, headers, problem: { kind: "variant", variant } };
  const fen = raw.headers.get("FEN");
  if (fen !== undefined && !isGameFen(fullFen(fen)))
    return { ok: false, headers, problem: { kind: "bad_start" } };
  if (raw.sans.length === 0) return { ok: false, headers, problem: { kind: "no_moves" } };
  const chess = new Chess(fen === undefined ? STANDARD_START : fullFen(fen));
  const startFen = chess.fen();
  const moves: string[] = [];
  for (const san of raw.sans) {
    const moveNumber = chess.moveNumber();
    const colour = chess.turn();
    try {
      moves.push(chess.move(cleanSan(san)).lan);
    } catch {
      return { ok: false, headers, problem: { kind: "illegal_move", moveNumber, colour, san } };
    }
  }
  return { ok: true, headers, startFen, moves };
}

/** The games in pasted PGN text, each read or with the reason it can't be. Never throws. */
export function parsePgn(text: string): PgnParse {
  if (text.length > PGN_LIMITS.characters) return { kind: "too_long" };
  const raw = rawGames(text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  if (raw.length === 0) return { kind: "empty" };
  if (raw.length > PGN_LIMITS.games) return { kind: "too_many", count: raw.length };
  return { kind: "games", games: raw.map(readGame) };
}
