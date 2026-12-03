/**
 * The facts a rule reads about a move (docs/spec/rules.md, Inputs): the positions before and
 * after it, the move, the moves before it, and the engine's verdict when the host has one.
 *
 * They are built from the game (its start position and its moves) rather than handed in one
 * by one, so they can't disagree: `before` is where the last move was played, `after` is
 * what it led to, and the mover is the side to move in `before`.
 */

import { Chess, type Move } from "chess.js";
import {
  BoardError,
  Position,
  isPieceType,
  opposite,
  type Colour,
  type PieceType,
} from "@chess-teacher/board";
import { PackError } from "./errors.ts";
import type { EvalInput } from "./schema.ts";

export const STANDARD_START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** A move as a rule sees it (`move`, each of `history`, `eval.best`). */
export class MoveFact {
  constructor(
    readonly uci: string,
    readonly san: string,
    readonly side: Colour,
    readonly from: string,
    readonly to: string,
    /** The piece that moved, as it was before the move: a promoting pawn is a pawn. */
    readonly piece: PieceType,
    /** The piece taken, en passant included (where `to` was empty); null for none. */
    readonly captured: PieceType | null,
    readonly promotion: PieceType | null,
    readonly castle: boolean,
  ) {}
}

/** The engine's verdict, from the mover's side, in centipawns. CEL ints are bigints. */
export class EvalFact {
  constructor(
    readonly before: bigint,
    readonly after: bigint,
    /** `before - after`: what the move cost against the best move. Negative when it did better. */
    readonly drop: bigint,
    readonly best: MoveFact,
    /** The engine's expected reply to the move, or null when it has none (version 5). */
    readonly reply: MoveFact | null,
    /** The position after that reply, or null with no reply (version 5). */
    readonly after_reply: Position | null,
  ) {}
}

export interface MoveInput {
  /** The game's start position (FEN). */
  start: string;
  /** The game's moves from `start` in UCI. The last is the move judged; the others are its history. */
  moves: readonly string[];
  /** The engine's verdict on the last move, or null when the host has no engine. */
  eval: EvalInput | null;
}

export interface MoveFacts {
  before: Position;
  after: Position;
  move: MoveFact;
  history: MoveFact[];
  me: Colour;
  opp: Colour;
  /** How many legal moves `me` had in `before` (version 6). */
  legalMoveCount: number;
  /** The castling moves legal for `me` in `before`, in UCI: what a rule advising `castle` advises. */
  castles: string[];
  eval: EvalFact | null;
}

const UCI = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;

const pieceType = (t: string | undefined): PieceType | null => (t !== undefined && isPieceType(t) ? t : null);

function fact(m: Move): MoveFact {
  const piece = pieceType(m.piece);
  if (!piece) throw new PackError("invalid_input", `unknown piece ${m.piece}`);
  return new MoveFact(
    m.lan,
    m.san,
    m.color,
    m.from,
    m.to,
    piece,
    pieceType(m.captured),
    pieceType(m.promotion),
    m.isKingsideCastle() || m.isQueensideCastle(),
  );
}

function play(chess: Chess, uci: string): MoveFact {
  const parts = UCI.exec(uci);
  if (!parts) throw new PackError("invalid_input", `not a move in UCI: ${JSON.stringify(uci)}`);
  const [, from = "", to = "", promotion] = parts;
  let move: Move;
  try {
    move = chess.move({ from, to, promotion });
  } catch {
    throw new PackError("invalid_input", `${uci} is not legal in ${chess.fen()}`);
  }
  // chess.js plays e2e4q as e2e4; a promotion that didn't happen means the move was misread.
  if (promotion !== undefined && move.promotion === undefined) {
    chess.undo();
    throw new PackError("invalid_input", `${uci} promotes, and the move isn't a promotion`);
  }
  return fact(move);
}

/** The spec's strict FEN reading first, then chess.js, which also refuses an illegal position. */
function startGame(start: string): Chess {
  try {
    new Position(start);
  } catch (err) {
    if (err instanceof BoardError) throw new PackError("invalid_fen", err.message);
    throw err;
  }
  try {
    return new Chess(start);
  } catch (err) {
    throw new PackError("invalid_fen", err instanceof Error ? err.message : String(err));
  }
}

/**
 * The facts about `uci`, played in `chess` from `before`, with the engine's verdict `e` on it.
 * Leaves `chess` as it found it.
 */
function judged(
  chess: Chess,
  before: Position,
  history: MoveFact[],
  uci: string,
  e: EvalInput | null,
): MoveFacts {
  const legalMoveCount = chess.moves().length;
  // The king's moves only: a verbose move costs chess.js two FENs, and this runs every move.
  const castles = chess
    .moves({ piece: "k", verbose: true })
    .filter((m) => m.isKingsideCastle() || m.isQueensideCastle())
    .map((m) => m.lan);
  let best: MoveFact | null = null;
  if (e) {
    if (!(Number.isInteger(e.before) && Number.isInteger(e.after)))
      throw new PackError("invalid_input", "engine scores are whole centipawns");
    best = play(chess, e.best);
    chess.undo();
  }
  const move = play(chess, uci);
  const after = new Position(chess.fen());
  let reply: MoveFact | null = null;
  let afterReply: Position | null = null;
  try {
    if (e?.reply !== undefined) {
      reply = play(chess, e.reply);
      afterReply = new Position(chess.fen());
      chess.undo();
    }
  } finally {
    chess.undo();
  }
  return {
    before,
    after,
    move,
    history,
    me: move.side,
    opp: opposite(move.side),
    legalMoveCount,
    castles,
    eval:
      e && best
        ? new EvalFact(BigInt(e.before), BigInt(e.after), BigInt(e.before - e.after), best, reply, afterReply)
        : null,
  };
}

/** The facts about the last move of a game. Throws `invalid_fen` or `invalid_input`. */
export function moveFacts(input: MoveInput): MoveFacts {
  return new Replay(input.start).judge(input.moves, input.eval);
}

/**
 * A game replayed as it is played: each call judges the last of the moves it is given, playing
 * only those it hasn't seen. A session judges the player's every move, and replaying the
 * whole game each time is most of what judging a move late in it costs (benchmark.md, Rules).
 */
export class Replay {
  private chess: Chess;
  /** The moves `chess` has played, and the facts about each. */
  private played: string[] = [];
  private history: MoveFact[] = [];

  constructor(readonly start: string) {
    this.chess = startGame(start);
  }

  /** The facts about the last of `moves`, a game from `start`. Throws `invalid_input`. */
  judge(moves: readonly string[], e: EvalInput | null): MoveFacts {
    const last = moves[moves.length - 1];
    if (last === undefined) throw new PackError("invalid_input", "a game with no moves has no move to judge");
    const prior = moves.slice(0, -1);
    // Taken back, or another line: start again.
    if (prior.length < this.played.length || this.played.some((m, i) => m !== prior[i])) this.reset();
    try {
      for (const uci of prior.slice(this.played.length)) {
        this.history.push(play(this.chess, uci));
        this.played.push(uci);
      }
      return judged(this.chess, new Position(this.chess.fen()), this.history.slice(), last, e);
    } catch (err) {
      this.reset();
      throw err;
    }
  }

  private reset(): void {
    this.chess = new Chess(this.start);
    this.played = [];
    this.history = [];
  }
}

/**
 * The facts about every move of a game, in one replay: `evals[i]` is the engine's verdict on
 * `moves[i]`, or null. For a caller judging a whole game at once.
 */
export function gameFacts(
  start: string,
  moves: readonly string[],
  evals: readonly (EvalInput | null)[],
): MoveFacts[] {
  const chess = startGame(start);
  const history: MoveFact[] = [];
  return moves.map((uci, i) => {
    const facts = judged(chess, new Position(chess.fen()), history.slice(), uci, evals[i] ?? null);
    history.push(play(chess, uci));
    return facts;
  });
}
