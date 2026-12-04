/**
 * The engines a game runs on, all in Web Workers so they never block the UI:
 * - Stockfish at full strength for analysis, and for the opponent's moves while it punishes
 *   a mistake (the WASM "lite, single-threaded" build).
 * - Maia-3 for the opponent's normal moves, at the game's rating (maia.ts).
 * And, beside them, the principle packs' rules (rules.ts), which judge each of the player's moves.
 */

import type { Engine, Engines, RuleJudge } from "@chess-teacher/core";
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

/** The analyst and the packs' rules: what analysing a game needs, without its opponent. */
function startedAnalysis(): {
  analyst: Promise<{ engine: UciEngine; depth: number }>;
  rules: Promise<RuleJudge | null>;
} {
  analyst ??= startAnalyst();
  // Built in, so they can't fail to load but by a bug: then the game goes on without them.
  rules ??= import("./rules.ts")
    .then((m) => m.builtInRules())
    .catch((err: unknown) => {
      console.error("The principle packs' rules didn't load", err);
      return null;
    });
  return { analyst, rules };
}

function started(): {
  analyst: Promise<{ engine: UciEngine; depth: number }>;
  maia: Promise<MaiaNetwork>;
  rules: Promise<RuleJudge | null>;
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
  const [{ engine, depth }, network, judge] = await Promise.all([
    engines.analyst,
    engines.maia,
    engines.rules,
  ]);
  // Temperature 1: Maia samples its move as it was trained to, so it errs like a player of
  // that rating. It assumes the player is rated the same.
  const opponent = new MaiaEngine(network, opponentRating, 1);
  return { engines: { analyst: engine, opponent, ...(judge ? { rules: judge } : {}) }, depth };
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

/** An imported game's opponent: its moves were played already, so it is never asked for one. */
const PLAYED_ALREADY: Engine = {
  analyse: () => Promise.reject(new Error("An imported game's opponent doesn't move.")),
  play: () => Promise.reject(new Error("An imported game's opponent doesn't move.")),
};

/**
 * What replaying an imported game needs (the core's `analyseGame`): the analyst and the packs'
 * rules, at this device's depth, as a live game has them. It doesn't start the opponent's
 * network, a 9 MB download: the game's own moves stand in for it.
 */
export async function getReplayEngines(): Promise<{ engines: Engines; depth: number }> {
  const engines = startedAnalysis();
  const [{ engine, depth }, rules] = await Promise.all([engines.analyst, engines.rules]);
  return { engines: { analyst: engine, opponent: PLAYED_ALREADY, ...(rules ? { rules } : {}) }, depth };
}
