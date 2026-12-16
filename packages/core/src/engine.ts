/** What the teaching core needs from a chess engine. Adapters live in @chess-teacher/engine. */

import type { OpeningBook } from "./openings.ts";
import type { RuleJudge } from "./rules.ts";

export const MATE_SCORE = 10_000;

/** A score at least this close to `MATE_SCORE` is a forced mate, not a material count. */
const MATE_BAND = 300;

/**
 * A score as a player would read it, from the side it's scored for: a forced mate in so many of
 * the mating side's moves (0: checkmate on the board), or how many pawns ahead (negative:
 * behind). What to say about it is the app's choice.
 */
export type Balance = { kind: "mate"; moves: number; winning: boolean } | { kind: "pawns"; pawns: number };

export function balanceOf(score: number): Balance {
  if (Math.abs(score) < MATE_SCORE - MATE_BAND) return { kind: "pawns", pawns: score / 100 };
  const plies = MATE_SCORE - Math.abs(score);
  return { kind: "mate", moves: Math.ceil(plies / 2), winning: score > 0 };
}

export interface Candidate {
  /** First move, in UCI notation (e.g. "e2e4", "e7e8q"). */
  move: string;
  /** Centipawns from the point of view of the side to move; mates are ±(MATE_SCORE − plies). */
  score: number;
  /** Principal variation in UCI, starting with `move`. */
  pv: string[];
}

/**
 * An `AbortSignal`, typed by what is read of it, since the core runs where the DOM's types don't.
 */
export interface StopSignal {
  readonly aborted: boolean;
  addEventListener(type: "abort", listener: () => void): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

/** Thrown by a search, or by `analyseGame`, once its signal is aborted. */
export class AnalysisCancelled extends Error {
  constructor() {
    super("The analysis was cancelled.");
    this.name = "AnalysisCancelled";
  }
}

/**
 * How deep to analyse, how many lines to give, and, if given, the only moves to consider and
 * what stops the search.
 */
export interface AnalyseOptions {
  depth: number;
  multipv: number;
  /**
   * Search only these moves (UCI `searchmoves`): what the engine makes of a rule's advice
   * when it isn't the engine's own best move. All legal moves when left out.
   */
  moves?: readonly string[];
  /**
   * Once aborted, the engine stops searching, and `analyse` rejects with `AnalysisCancelled`
   * rather than answer with what it found: a search stopped is never anyone's answer.
   */
  signal?: StopSignal;
}

export interface Engine {
  /** Analyse a position. Returns up to `multipv` candidates, best first. */
  analyse(fen: string, opts: AnalyseOptions): Promise<Candidate[]>;
  /**
   * Pick a move to play (respecting any strength limit the engine was created with).
   * `history` is the game's positions before `fen`, oldest first: a human-like engine (Maia)
   * reads the last few to see how the position came about; Stockfish ignores it.
   */
  play(fen: string, opts: { movetimeMs: number; history: readonly string[] }): Promise<string>;
}

/**
 * `engine`, with every search stopped once `signal` is aborted. Each method is delegated, not
 * spread: a class engine's methods live on its prototype, which a spread drops.
 */
export function stoppedBy(engine: Engine, signal: StopSignal): Engine {
  return {
    analyse: (fen, opts) => engine.analyse(fen, { ...opts, signal }),
    play: (fen, opts) => engine.play(fen, opts),
  };
}

/** The engines a game needs: full-strength analysis, and the opponent's normal moves. */
export interface Engines {
  analyst: Engine;
  opponent: Engine;
  /** The principle packs' rules, judged on each of the player's moves; none without it (rules.ts). */
  rules?: RuleJudge;
  /**
   * The opening book: a move of the player's into it is never taught (`inBook`). Without it,
   * every move is judged.
   */
  book?: OpeningBook;
}

/** A classical evaluation broken down by term, in pawns from White's point of view. */
export interface EvalTrace {
  /** e.g. "Mobility" → { mg: -0.18, eg: -0.28 } */
  terms: Record<string, { mg: number; eg: number }>;
  total: number;
}

/**
 * An engine with a classical, term-by-term static evaluation (Stockfish 11 and earlier).
 * Used as a second opinion on *why* one line is better than another. Returns null when no
 * breakdown is available (e.g. the side to move is in check).
 */
export interface ClassicalEval {
  evalTrace(fen: string): Promise<EvalTrace | null>;
}
