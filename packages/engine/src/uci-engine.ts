/**
 * A UCI engine over any line-based transport: a child process in Node, a Web Worker
 * running Stockfish WASM in the browser, or a native module on mobile later.
 * Platform-independent: transports are supplied by the caller.
 */

import {
  AnalysisCancelled,
  type AnalyseOptions,
  type Candidate,
  type ClassicalEval,
  type Engine,
  type EvalTrace,
} from "@chess-teacher/core";
import { parseEvalTrace } from "./eval-trace.ts";
import { AnalysisCollector } from "./uci.ts";

export interface UciTransport {
  send(command: string): void;
  /** Register the handler for every line the engine prints. Called once. */
  onLine(handler: (line: string) => void): void;
  close(): void | Promise<void>;
}

export interface UciEngineOptions {
  /** Stockfish "Skill Level" (0–20); omit for full strength. */
  skill?: number;
  /** Search threads; omit to keep the engine's default (1 for Stockfish). */
  threads?: number;
  /** Hash table size in MB (keep small in browsers). */
  hashMb?: number;
}

export class UciEngine implements Engine, ClassicalEval {
  private readonly waiters: { match: (line: string) => boolean; resolve: (line: string) => void }[] = [];
  private listener: ((line: string) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private multipv = 1;
  /**
   * Whether the engine is searching: from a `go` to its `bestmove`. Only then is a `stop` sent,
   * so the engine answers it with that search's `bestmove`, and no other.
   */
  private searching = false;

  private constructor(private readonly transport: UciTransport) {
    transport.onLine((line) => {
      if (line.startsWith("bestmove")) this.searching = false;
      this.listener?.(line);
      const i = this.waiters.findIndex((w) => w.match(line));
      if (i !== -1) this.waiters.splice(i, 1)[0]!.resolve(line);
    });
  }

  static async start(transport: UciTransport, opts: UciEngineOptions = {}): Promise<UciEngine> {
    const engine = new UciEngine(transport);
    engine.transport.send("uci");
    await engine.waitFor((l) => l === "uciok");
    // Only when asked: some builds (e.g. single-threaded JavaScript ones) hang on it.
    if (opts.threads !== undefined) engine.transport.send(`setoption name Threads value ${opts.threads}`);
    if (opts.hashMb !== undefined) engine.transport.send(`setoption name Hash value ${opts.hashMb}`);
    if (opts.skill !== undefined) engine.transport.send(`setoption name Skill Level value ${opts.skill}`);
    engine.transport.send("isready");
    await engine.waitFor((l) => l === "readyok");
    return engine;
  }

  /**
   * Once `opts.signal` is aborted, a search waiting its turn is never sent, and one under way is
   * stopped (UCI `stop`); either way the call rejects with `AnalysisCancelled`. A stopped search
   * still ends with its own `bestmove`, waited for here, so the next search's answer is its own.
   */
  analyse(fen: string, opts: AnalyseOptions): Promise<Candidate[]> {
    const { signal } = opts;
    return this.serial(async () => {
      if (signal?.aborted) throw new AnalysisCancelled();
      this.setMultipv(opts.multipv);
      const collector = new AnalysisCollector();
      this.listener = (line) => collector.add(line);
      this.transport.send(`position fen ${fen}`);
      const among = opts.moves?.length ? ` searchmoves ${opts.moves.join(" ")}` : "";
      const stop = () => {
        if (this.searching) this.transport.send("stop");
      };
      signal?.addEventListener("abort", stop);
      try {
        await this.search(`go depth ${opts.depth}${among}`);
      } finally {
        signal?.removeEventListener("abort", stop);
        this.listener = null;
      }
      if (signal?.aborted) throw new AnalysisCancelled();
      return collector.candidates();
    });
  }

  play(fen: string, opts: { movetimeMs: number; history: readonly string[] }): Promise<string> {
    return this.serial(async () => {
      this.setMultipv(1);
      this.transport.send(`position fen ${fen}`);
      const line = await this.search(`go movetime ${opts.movetimeMs}`);
      return line.split(/\s+/)[1]!;
    });
  }

  /** Stockfish's `eval` command (classical engines only). */
  evalTrace(fen: string): Promise<EvalTrace | null> {
    return this.serial(async () => {
      const lines: string[] = [];
      this.listener = (line) => lines.push(line);
      this.transport.send(`position fen ${fen}`);
      this.transport.send("eval");
      this.transport.send("isready");
      await this.waitFor((l) => l === "readyok");
      this.listener = null;
      return parseEvalTrace(lines);
    });
  }

  async close(): Promise<void> {
    this.transport.send("quit");
    await this.transport.close();
  }

  private setMultipv(n: number): void {
    if (n !== this.multipv) {
      this.transport.send(`setoption name MultiPV value ${n}`);
      this.multipv = n;
    }
  }

  /** Sends a `go` command and waits for its `bestmove` line. */
  private search(go: string): Promise<string> {
    const answered = this.waitFor((l) => l.startsWith("bestmove"));
    this.searching = true;
    this.transport.send(go);
    return answered;
  }

  private waitFor(match: (line: string) => boolean): Promise<string> {
    return new Promise((resolve) => this.waiters.push({ match, resolve }));
  }

  /** One command sequence at a time: UCI is a single conversation. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
