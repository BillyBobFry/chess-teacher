/**
 * An engine that replays recorded output. Stockfish's results vary from run to run, so
 * tests replay what a real engine returned when the game was recorded
 * (tools/sim/src/record-games.ts); any difference in lessons is then down to the teaching
 * code, not the engine.
 */

import type { AnalyseOptions, Candidate, Engine } from "@chess-teacher/core";

export type RecordedCall =
  | { op: "analyse"; fen: string; multipv: number; depth: number; moves?: string[]; result: Candidate[] }
  | { op: "play"; fen: string; movetimeMs: number; result: string };

export class RecordedEngine implements Engine {
  private readonly analyses = new Map<string, Candidate[][]>();
  private readonly plays = new Map<string, string[]>();

  constructor(
    calls: RecordedCall[],
    private readonly name = "engine",
  ) {
    for (const c of calls) {
      if (c.op === "analyse") push(this.analyses, analysisKey(c.fen, c), c.result);
      else push(this.plays, c.fen, c.result);
    }
  }

  async analyse(fen: string, opts: AnalyseOptions): Promise<Candidate[]> {
    const key = analysisKey(fen, opts);
    const result = this.analyses.get(key)?.shift();
    if (!result) throw new Error(`${this.name}: no recorded analysis for ${key}`);
    return structuredCloneSafe(result);
  }

  async play(fen: string): Promise<string> {
    const result = this.plays.get(fen)?.shift();
    if (!result) throw new Error(`${this.name}: no recorded move for ${fen}`);
    return result;
  }

  /** Recorded calls that were never made (should be none after a faithful replay). */
  unused(): number {
    let n = 0;
    for (const v of this.analyses.values()) n += v.length;
    for (const v of this.plays.values()) n += v.length;
    return n;
  }
}

/** A search restricted to some moves is another search than the full one. */
const analysisKey = (fen: string, opts: AnalyseOptions): string =>
  `${fen}|${opts.multipv}|${opts.depth}${opts.moves?.length ? `|${opts.moves.join(" ")}` : ""}`;

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const structuredCloneSafe = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
