/**
 * The engines a game runs on, all in Web Workers so they never block the UI:
 * - Stockfish at full strength for analysis, and for the opponent's moves while it punishes
 *   a mistake (the WASM "lite, single-threaded" build).
 * - Maia-3 for the opponent's normal moves, at the game's rating (maia.ts).
 * And, beside them, the principle packs' rules (rules.ts), which judge each of the player's moves,
 * and the opening book, whose moves are never taught.
 */

import {
  loadOpeningBook,
  type Engine,
  type Engines,
  type OpeningBook,
  type RuleJudge,
} from "@chess-teacher/core";
import { MaiaEngine, UciEngine, type MaiaNetwork, type UciTransport } from "@chess-teacher/engine";
import { startMaiaNetwork } from "./maia.ts";

const SCRIPT = `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`;

function workerTransport(): UciTransport {
  const worker = new Worker(SCRIPT);
  return {
    send: (command) => worker.postMessage(command),
    onLine: (handler) => {
      worker.onmessage = (e: MessageEvent) => {
        for (const line of String(e.data).split("\n")) if (line) handler(line);
      };
    },
    close: () => worker.terminate(),
  };
}

/** A middlegame position used to measure how fast this device analyses. */
const BENCH_FEN = "r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R2QKB1R w KQ - 0 9";

let analyst: Promise<{ engine: UciEngine; depth: number }> | null = null;
let maia: Promise<MaiaNetwork> | null = null;
let rules: Promise<RuleJudge | null> | null = null;
let book: Promise<OpeningBook | null> | null = null;

/**
 * Analysis depth for this device: 12 normally, 10 if a depth-12 analysis is slow
 * (older phones). Measured once, when the engine first starts.
 */
async function startAnalyst(): Promise<{ engine: UciEngine; depth: number }> {
  const engine = await UciEngine.start(workerTransport(), { hashMb: 16 });
  const t = performance.now();
  await engine.analyse(BENCH_FEN, { depth: 12, multipv: 3 });
  const ms = performance.now() - t;
  return { engine, depth: ms > 1500 ? 10 : 12 };
}

/** The analyst, the packs' rules and the book: what analysing a game needs, without its opponent. */
function startedAnalysis(): {
  analyst: Promise<{ engine: UciEngine; depth: number }>;
  rules: Promise<RuleJudge | null>;
  book: Promise<OpeningBook | null>;
} {
  analyst ??= startAnalyst();
  // Built in, so they can't fail to load but by a bug: then the game goes on without them.
  rules ??= import("./rules.ts")
    .then((m) => m.builtInRules())
    .catch((err: unknown) => {
      console.error("The principle packs' rules didn't load", err);
      return null;
    });
  // A chunk of its own, loaded before the first move is judged. If it doesn't arrive, the game
  // goes on teaching book moves as well, and the next move tries again (every move asks for its
  // engines). No timeout: it is same-origin, and the analyst and Maia carry the same risk.
  book ??= loadOpeningBook().catch((err: unknown) => {
    console.error("The opening book didn't load", err);
    book = null;
    return null;
  });
  return { analyst, rules, book };
}

function started(): {
  analyst: Promise<{ engine: UciEngine; depth: number }>;
  maia: Promise<MaiaNetwork>;
  rules: Promise<RuleJudge | null>;
  book: Promise<OpeningBook | null>;
} {
  const analysis = startedAnalysis();
  if (!maia) {
    const network = startMaiaNetwork();
    maia = network;
    // A failed download is reported when a game needs the opponent, and tried again then.
    network.catch(() => {
      if (maia === network) maia = null;
    });
  }
  return { ...analysis, maia };
}

/**
 * Start the engines without waiting for them, so they're ready by the time the player has
 * chosen their game: the opponent's network is a 9 MB download the first time.
 */
export function startEngines(): void {
  started();
}

export async function getEngines(opponentRating: number): Promise<{ engines: Engines; depth: number }> {
  const engines = started();
  const [{ engine, depth }, network, judge, openings] = await Promise.all([
    engines.analyst,
    engines.maia,
    engines.rules,
    engines.book,
  ]);
  // Temperature 1: Maia samples its move as it was trained to, so it errs like a player of
  // that rating. It assumes the player is rated the same.
  const opponent = new MaiaEngine(network, opponentRating, 1);
  return {
    engines: {
      analyst: engine,
      opponent,
      ...(judge ? { rules: judge } : {}),
      ...(openings ? { book: openings } : {}),
    },
    depth,
  };
}

/**
 * What practice needs: the full-strength analyst and the packs' rules. It doesn't wait for the
 * opponent's network, which practice never plays.
 */
export async function getAnalysis(): Promise<{ engine: Engine; depth: number; rules: RuleJudge | null }> {
  const engines = started();
  const [{ engine, depth }, rules] = await Promise.all([engines.analyst, engines.rules]);
  return { engine, depth, rules };
}

/**
 * What the review's searches need (move verdicts, architecture §5.4): the analyst alone, at this
 * device's depth, as `getAnalysis` has it. It starts neither the opponent's network, a 9 MB
 * download, nor the packs' rules or the book, which a search of one position doesn't use.
 */
export async function getAnalyst(): Promise<{ engine: Engine; depth: number }> {
  analyst ??= startAnalyst();
  return analyst;
}

/**
 * What analysing an imported game needs (the core's `analyseGame`): the analyst, the packs'
 * rules and the book, at this device's depth, as a live game has them. No opponent: it doesn't
 * start the opponent's network, a 9 MB download, as the game's own moves stand in for it.
 */
export async function getImportEngines(): Promise<{ engines: Omit<Engines, "opponent">; depth: number }> {
  const engines = startedAnalysis();
  const [{ engine, depth }, rules, openings] = await Promise.all([
    engines.analyst,
    engines.rules,
    engines.book,
  ]);
  return {
    engines: { analyst: engine, ...(rules ? { rules } : {}), ...(openings ? { book: openings } : {}) },
    depth,
  };
}
