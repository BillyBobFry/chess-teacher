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

/** The facts about the last move of a game. Throws `invalid_fen` or `invalid_input`. */
export function moveFacts(input: MoveInput): MoveFacts {
  if (input.moves.length === 0)
    throw new PackError("invalid_input", "a game with no moves has no move to judge");
  const evals = input.moves.map((_, i) => (i === input.moves.length - 1 ? input.eval : null));
  const facts = gameFacts(input.start, input.moves, evals);
  const last = facts[facts.length - 1];
  if (!last) throw new PackError("invalid_input", "a game with no moves has no move to judge");
  return last;
}

/**
 * The facts about every move of a game, in one replay: `evals[i]` is the engine's verdict on
 * `moves[i]`, or null. Replaying is most of the cost of judging one move late in a game
 * (docs/spec/benchmark.md), so a caller judging a whole game should use this.
 */
export function gameFacts(
  start: string,
  moves: readonly string[],
  evals: readonly (EvalInput | null)[],
): MoveFacts[] {
  // The spec's strict FEN reading first, then chess.js, which also refuses an illegal position.
  try {
    new Position(start);
  } catch (err) {
    if (err instanceof BoardError) throw new PackError("invalid_fen", err.message);
    throw err;
  }
  let chess: Chess;
  try {
    chess = new Chess(start);
  } catch (err) {
    throw new PackError("invalid_fen", err instanceof Error ? err.message : String(err));
  }
  const played: MoveFact[] = [];
  const out: MoveFacts[] = [];
  let before = new Position(chess.fen());
  moves.forEach((uci, i) => {
    const e = evals[i] ?? null;
    let best: MoveFact | null = null;
    if (e) {
      if (!(Number.isInteger(e.before) && Number.isInteger(e.after)))
        throw new PackError("invalid_input", "engine scores are whole centipawns");
      best = play(chess, e.best);
      chess.undo();
    }
    const move = play(chess, uci);
    const after = new Position(chess.fen());
    out.push({
      before,
      after,
      move,
      history: played.slice(),
      me: move.side,
      opp: opposite(move.side),
      eval:
        e && best ? new EvalFact(BigInt(e.before), BigInt(e.after), BigInt(e.before - e.after), best) : null,
    });
    played.push(move);
    before = after;
  });
  return out;
}
