/**
 * Reading games pasted as PGN, the text chess sites export. Tolerant of what real exports
 * hold (comments and clocks, NAGs, side lines, Windows line endings, missing headers), and of
 * a paste of several games: one that can't be read is reported, and the rest still are.
 * Writing a game as PGN, for the player to keep or take to another site.
 */

import { Chess } from "chess.js";
import type { Colour } from "./board.ts";
import { STANDARD_START, isGameFen, uciParts } from "./game.ts";
import { gameOutcome, type RecordedResult, type SessionState } from "./session.ts";

/** The most a paste may hold: enough for a session's worth of games, small enough to analyse. */
export const PGN_LIMITS = { games: 50, characters: 1_000_000 } as const;

/**
 * The headers kept from a game: who played, how it ended, where and when, and the opening the
 * site named. Lichess writes the time in UTC (`UTCDate`, `UTCTime`), Chess.com its own clock's
 * (`StartTime`, `EndTime`) and the game's address (`Link`).
 */
const PGN_HEADERS = [
  "Event",
  "Site",
  "Link",
  "Date",
  "UTCDate",
  "UTCTime",
  "StartTime",
  "EndTime",
  "White",
  "Black",
  "Result",
  "WhiteElo",
  "BlackElo",
  "Termination",
  "ECO",
  "Opening",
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
  | {
      ok: true;
      headers: PgnHeaders;
      startFen: string;
      /** UCI. */
      moves: string[];
      /** The game as written: its own text, not the rest of the paste, without the space around it. */
      pgn: string;
    }
  | { ok: false; headers: PgnHeaders; problem: PgnProblem };

export type PgnParse =
  | { kind: "games"; games: PgnGame[] }
  /** Nothing that looks like a game. */
  | { kind: "empty" }
  | { kind: "too_long" }
  | { kind: "too_many"; count: number };

/**
 * A game as written: its headers (all of them), its main line's moves in SAN, and where its text
 * starts and ends in the paste: from its first header or move to the next game's.
 */
interface RawGame {
  headers: Map<string, string>;
  sans: string[];
  result: string | null;
  start: number;
  end: number;
}

const RESULT = /^(1-0|0-1|1\/2-1\/2|½-½|\*)$/;
const HEADER = /\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/y;
/**
 * A header line whose value holds quotes left unescaped (`[Event "He said "hi""]`): its value
 * runs from the first quote to the last on the line.
 */
const LOOSE_HEADER = /\[\s*([A-Za-z0-9_]+)\s+"(.*)"\s*\][ \t]*(?=\n|$)/y;
/** A line that starts with a header: where a comment left open ends. */
const HEADER_LINE = /\n\[\s*[A-Za-z0-9_]+\s+"/;
const WORD = /[^\s{}()[\];]+/y;
const VARIANTS_OF_STANDARD = /^(standard|from position)$/i;

/** Splits the text into games, keeping only the main line's moves. */
function rawGames(text: string): RawGame[] {
  const games: RawGame[] = [];
  const empty = (): RawGame => ({ headers: new Map(), sans: [], result: null, start: -1, end: text.length });
  let current = empty();
  /** Ends the game so far where the next one starts, at `at`. */
  const flush = (at: number) => {
    if (current.headers.size > 0 || current.sans.length > 0) games.push({ ...current, end: at });
    current = empty();
  };
  const ended = () => current.result !== null || current.sans.length > 0;
  const begin = (at: number) => {
    if (current.start === -1) current.start = at;
  };
  /** Where the move number before the next move is written ("1." of "1. d4"), when it is apart. */
  let numberAt: number | null = null;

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
      LOOSE_HEADER.lastIndex = i;
      const strict = HEADER.exec(text);
      const header = strict ?? (lineStart ? LOOSE_HEADER.exec(text) : null);
      if (!header) {
        i += 1;
        continue;
      }
      const at = i;
      i = strict ? HEADER.lastIndex : LOOSE_HEADER.lastIndex;
      // A header ends any side line left open, and starts a new game after one with moves.
      depth = 0;
      numberAt = null;
      if (ended()) flush(at);
      begin(at);
      const [, name = "", value = ""] = header;
      current.headers.set(name, value.replace(/\\(.)/g, "$1"));
    } else {
      const at = i;
      WORD.lastIndex = i;
      const word = WORD.exec(text)?.[0] ?? c;
      i += word.length;
      if (depth > 0) continue;
      if (RESULT.test(word)) {
        // A number with no move before the result belongs to this game, not the next.
        numberAt = null;
        current.result = word === "½-½" ? "1/2-1/2" : word;
        continue;
      }
      const san = word.replace(/^\d+\.+/, "");
      if (san === "") numberAt ??= at;
      // Move numbers, NAGs ($4), annotations standing alone (!?, +-) and "e.p." are not moves.
      if (san === "" || san === "e.p." || !/^([A-Za-z]|0-0|--)/.test(san)) continue;
      // A game with no headers starts at its first move's number.
      const from = numberAt ?? at;
      numberAt = null;
      if (current.result !== null) flush(from);
      begin(from);
      current.sans.push(san);
    }
  }
  flush(text.length);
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

function readGame(raw: RawGame, text: string): PgnGame {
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
  return { ok: true, headers, startFen, moves, pgn: text.slice(raw.start, raw.end).trim() };
}

/** The games in pasted PGN text, each read or with the reason it can't be. Never throws. */
export function parsePgn(text: string): PgnParse {
  if (text.length > PGN_LIMITS.characters) return { kind: "too_long" };
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const raw = rawGames(clean);
  if (raw.length === 0) return { kind: "empty" };
  if (raw.length > PGN_LIMITS.games) return { kind: "too_many", count: raw.length };
  return { kind: "games", games: raw.map((game) => readGame(game, clean)) };
}

/** When a game was played; only its day when `timeKnown` is false, held at midnight UTC. */
export interface PlayedAt {
  /** An ISO instant in UTC. */
  at: string;
  timeKnown: boolean;
}

/** The earliest year taken as a game's: before it, a PGN's date is garbage. As the API's. */
const PLAYED_FROM_YEAR = 1000;
/**
 * How far ahead of now a game's date may be: a day, for the clocks and time zones that differ.
 * The API holds an imported game's date to it too, against the server's clock.
 */
export const PLAYED_AHEAD_MS = 24 * 60 * 60 * 1000;

const DATE = /^(\d{4})\.(\d{2})\.(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** A PGN date ("2024.03.09") as "2024-03-09", or null when any part is unknown or it's no day there is. */
function dayOf(value: string | undefined): string | null {
  const match = DATE.exec(value?.trim() ?? "");
  if (!match) return null;
  const [, year = "", month = "", day = ""] = match;
  const iso = `${year}-${month}-${day}`;
  const at = new Date(`${iso}T00:00:00Z`);
  // Date reads 2024-02-30 as 1 March: a day that isn't there doesn't come back the same.
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== iso) return null;
  return Number(year) >= PLAYED_FROM_YEAR ? iso : null;
}

/** A PGN time ("14:02:33", or "14:02") as "14:02:33", or null when it isn't a time of day. */
function timeOf(value: string | undefined): string | null {
  const match = TIME.exec(value?.trim() ?? "");
  if (!match) return null;
  const [, hours = "", minutes = "", seconds = "00"] = match;
  return Number(hours) < 24 && Number(minutes) < 60 && Number(seconds) < 60
    ? `${hours}:${minutes}:${seconds}`
    : null;
}

/** The day and time a game's headers give, in the order `playedAtOf` prefers them. */
function dayAndTime(headers: PgnHeaders): { day: string; time: string | null } | null {
  const utcDay = dayOf(headers.UTCDate);
  const utcTime = timeOf(headers.UTCTime);
  if (utcDay && utcTime) return { day: utcDay, time: utcTime };
  const day = dayOf(headers.Date);
  const time = timeOf(headers.StartTime) ?? timeOf(headers.EndTime);
  if (day && time) return { day, time };
  const only = utcDay ?? day;
  return only ? { day: only, time: null } : null;
}

/**
 * When a game was played, as far as its headers say: Lichess's UTC date and time; otherwise its
 * date and Chess.com's start (or end) time, taken as UTC, as the PGN doesn't say whose clock
 * they are on; otherwise its day alone. Null when no date is whole, or it is more than a day
 * after `now` (ms since the epoch).
 */
export function playedAtOf(headers: PgnHeaders, now: number): PlayedAt | null {
  const played = dayAndTime(headers);
  if (!played) return null;
  const at = new Date(`${played.day}T${played.time ?? "00:00:00"}Z`);
  if (at.getTime() > now + PLAYED_AHEAD_MS) return null;
  return { at: at.toISOString(), timeKnown: played.time !== null };
}

/**
 * The site a game was played on, as its `Site` or `Link` says: Lichess, Chess.com, or another
 * (or none it says). The API's `PLAYER_SERVICES`.
 */
export type PgnService = "lichess" | "chesscom" | "other";

export function serviceOf(headers: PgnHeaders): PgnService {
  const where = `${headers.Site ?? ""} ${headers.Link ?? ""}`.toLowerCase();
  if (where.includes("lichess.org")) return "lichess";
  if (where.includes("chess.com")) return "chesscom";
  return "other";
}

/**
 * How a game ended for the player who had `colour`, as its `Result` says (1-0, 0-1, 1/2-1/2);
 * null when it is unknown ("*"), missing or not a result. It says who won, not how: whether on
 * the board, on time or by resigning is the board's and `Termination`'s to say.
 */
export function resultOf(headers: PgnHeaders, colour: Colour): RecordedResult | null {
  switch (headers.Result?.trim()) {
    case "1-0":
      return colour === "w" ? "won" : "lost";
    case "0-1":
      return colour === "b" ? "won" : "lost";
    case "1/2-1/2":
      return "drawn";
    default:
      return null;
  }
}

/** A game to write as PGN: its moves from its saved state, and what its headers say. */
export interface PgnExport {
  state: Pick<SessionState, "startFen" | "moves" | "userColour" | "resigned" | "result">;
  /** A game still being played has no result yet (`*`). */
  finished: boolean;
  event: string;
  site: string;
  /**
   * The day it was played, `2026-11-02`, as the player's calendar has it: the app, not the
   * core, knows which calendar that is. Null when not known.
   */
  date: string | null;
  /** The names written for the player and their opponent, each on their own side. */
  players: { user: string; opponent: string };
  /** Null when not known: the player's own rating never is, so only the opponent's is written. */
  opponentRating: number | null;
  opening: string | null;
}

/** The longest line of moves an export writes: the PGN standard's export format asks for under 80. */
const PGN_LINE = 79;

/** A header's value, on one line (a line break would end the header) with its quotes escaped. */
const escapeHeader = (value: string) => value.replace(/[\r\n]/g, "").replace(/[\\"]/g, "\\$&");

/** `1-0`, `0-1` or `1/2-1/2` as the game ended, or `*` while it is played or when how it ended isn't known. */
function resultTag(game: PgnExport): string {
  if (!game.finished) return "*";
  const outcome = gameOutcome(game.state);
  if (outcome === "drawn") return "1/2-1/2";
  if (outcome === "ended") return "*";
  const whiteWon = (outcome === "won") === (game.state.userColour === "w");
  return whiteWon ? "1-0" : "0-1";
}

/**
 * A game as PGN: the seven headers every game has, the opponent's rating and the opening when
 * known, its start position when it isn't the standard one, and its moves, in lines of at most 79 characters.
 */
export function writePgn(game: PgnExport): string {
  const { state } = game;
  const result = resultTag(game);
  const [white, black] =
    state.userColour === "w"
      ? [game.players.user, game.players.opponent]
      : [game.players.opponent, game.players.user];
  const rating = game.opponentRating === null ? null : String(game.opponentRating);
  const standard = state.startFen === STANDARD_START;
  const headers: [string, string | null][] = [
    ["Event", game.event],
    ["Site", game.site],
    ["Date", game.date === null ? "????.??.??" : game.date.replaceAll("-", ".")],
    ["Round", "-"],
    ["White", white],
    ["Black", black],
    ["Result", result],
    [state.userColour === "w" ? "BlackElo" : "WhiteElo", rating],
    ["Opening", game.opening],
    ["SetUp", standard ? null : "1"],
    ["FEN", standard ? null : state.startFen],
  ];

  // Each move with its number when it has one, so a line never ends on a move number.
  const chess = new Chess(state.startFen);
  const tokens: string[] = [];
  for (const uci of state.moves) {
    const number = chess.moveNumber();
    const white = chess.turn() === "w";
    const san = chess.move(uciParts(uci)).san;
    if (white) tokens.push(`${number}. ${san}`);
    else if (tokens.length === 0) tokens.push(`${number}... ${san}`);
    else tokens.push(san);
  }
  tokens.push(result);
  const lines: string[] = [];
  let line = "";
  for (const token of tokens) {
    if (line === "") line = token;
    else if (line.length + 1 + token.length <= PGN_LINE) line += ` ${token}`;
    else {
      lines.push(line);
      line = token;
    }
  }
  lines.push(line);

  const written = headers.flatMap(([name, value]) =>
    value === null ? [] : [`[${name} "${escapeHeader(value)}"]`],
  );
  return `${written.join("\n")}\n\n${lines.join("\n")}\n`;
}

/**
 * The name to save a game's PGN under: `chess-teacher-2026-11-02-vs-opponent-1500.pgn`, from the
 * day it was played (`2026-11-02`, or null when not known) and the opponent's name, kept to what
 * any file system takes.
 */
export function pgnFileName(date: string | null, opponent: string): string {
  const name =
    opponent
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "opponent";
  return ["chess-teacher", ...(date === null ? [] : [date]), "vs", name].join("-") + ".pgn";
}
