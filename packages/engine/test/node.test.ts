/** Integration test against a real Stockfish process (skipped locally if none is installed). */

import { AnalysisCancelled } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { NodeUciEngine, findStockfish } from "../src/node.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
let available = true;
try {
  findStockfish();
} catch {
  available = false;
}

// CI installs Stockfish, so there a missing binary fails the test instead of skipping it.
describe.skipIf(!available && !process.env.CI)("NodeUciEngine", () => {
  it("analyses with MultiPV and plays moves", async () => {
    const engine = await NodeUciEngine.start();
    try {
      const cands = await engine.analyse(START, { depth: 8, multipv: 3 });
      expect(cands).toHaveLength(3);
      expect(new Set(cands.map((c) => c.move)).size).toBe(3);
      for (const c of cands) expect(c.pv[0]).toBe(c.move);
      expect(Math.abs(cands[0]!.score)).toBeLessThan(100);

      const mateIn1 = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
      const [best] = await engine.analyse(mateIn1, { depth: 6, multipv: 1 });
      expect(best).toMatchObject({ move: "d1d8", score: 9999 });

      // Restricted to some moves, as a rule's advice is checked (searchmoves).
      const among = await engine.analyse(START, { depth: 8, multipv: 2, moves: ["a2a3", "h2h4"] });
      expect(among.map((c) => c.move).sort()).toEqual(["a2a3", "h2h4"]);

      expect(await engine.play(START, { movetimeMs: 20, history: [] })).toMatch(/^[a-h][1-8][a-h][1-8]/);
    } finally {
      await engine.close();
    }
  });

  it("stops a deep search at once, and answers the next search with its own result", async () => {
    const engine = await NodeUciEngine.start();
    try {
      const stop = new AbortController();
      const deep = engine.analyse(START, { depth: 40, multipv: 1, signal: stop.signal });
      setTimeout(() => stop.abort(), 200);
      const started = Date.now();
      await expect(deep).rejects.toBeInstanceOf(AnalysisCancelled);
      expect(Date.now() - started).toBeLessThan(5_000);

      const mateIn1 = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
      const [best] = await engine.analyse(mateIn1, { depth: 6, multipv: 1 });
      expect(best).toMatchObject({ move: "d1d8", score: 9999 });
    } finally {
      await engine.close();
    }
  });
});
