/** The positions the conformance and regression tests sweep. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Chess } from "chess.js";

const FIXTURES = join(import.meta.dirname, "..", "..", "..", "tools", "sim", "fixtures", "features.json");
const recordedFens = (JSON.parse(readFileSync(FIXTURES, "utf8")) as { fen: string }[]).map((r) => r.fen);

/** mulberry32: a seeded generator, so the random games are the same on every run. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Random games that prefer captures and always promote when they can (to a random piece), to
 * reach the endgames, extra bishops and extra rooks recorded games rarely do. Each game is its
 * moves in UCI, from the standard start, with the position after each.
 */
export function randomGames(games: number, plies: number): { moves: string[]; fens: string[] }[] {
  const next = random(20261129);
  const out: { moves: string[]; fens: string[] }[] = [];
  for (let g = 0; g < games; g++) {
    const chess = new Chess();
    const game = { moves: [] as string[], fens: [] as string[] };
    for (let i = 0; i < plies && !chess.isGameOver(); i++) {
      const moves = chess.moves({ verbose: true });
      const promotions = moves.filter((m) => m.promotion);
      const captures = moves.filter((m) => m.captured);
      const pool = promotions.length ? promotions : captures.length && next() < 0.6 ? captures : moves;
      const move = pool[Math.floor(next() * pool.length)];
      if (!move) break;
      chess.move(move);
      game.moves.push(move.lan);
      game.fens.push(chess.fen());
    }
    out.push(game);
  }
  return out;
}

/** The seeded random games the sweeps use. */
export const RANDOM_GAMES = randomGames(40, 120);

export const POSITION_SETS: { name: string; fens: string[] }[] = [
  { name: `the recorded positions (${recordedFens.length})`, fens: recordedFens },
  { name: "positions from seeded random games", fens: RANDOM_GAMES.flatMap((g) => g.fens) },
];
