import { AnalysisCancelled, type Candidate } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { UciEngine, type UciTransport } from "../src/uci-engine.ts";

/**
 * An engine over a fake transport, as Stockfish answers: `stop` ends the search running with its
 * `bestmove`, and is ignored when none is. A search ends when the test says (`finish`), with the
 * move `moves` gives its position, so each answer tells which search it was.
 */
function fakeEngine(moves: Record<string, string>) {
  const sent: string[] = [];
  let say: (line: string) => void = () => {};
  let fen = "";
  let searching: string | null = null;
  const end = () => {
    if (searching === null) return;
    const move = moves[searching] ?? "0000";
    searching = null;
    say(`info depth 12 multipv 1 score cp 10 pv ${move}`);
    say(`bestmove ${move}`);
  };
  const transport: UciTransport = {
    send: (command) => {
      sent.push(command);
      if (command === "uci") queueMicrotask(() => say("uciok"));
      else if (command === "isready") queueMicrotask(() => say("readyok"));
      else if (command.startsWith("position fen ")) fen = command.slice("position fen ".length);
      else if (command.startsWith("go ")) searching = fen;
      else if (command === "stop") queueMicrotask(end);
    },
    onLine: (handler) => {
      say = handler;
    },
    close: () => {},
  };
  return {
    start: () => UciEngine.start(transport),
    sent,
    finish: end,
    searching: () => searching,
  };
}

const A = "fen-a";
const B = "fen-b";
const C = "fen-c";
const MOVES = { [A]: "e2e4", [B]: "d2d4", [C]: "c2c4" };
const answer = (move: string): Candidate[] => [{ move, score: 10, pv: [move] }];
const OPTS = { depth: 12, multipv: 1 };
/** Lets every pending reply and continuation run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const searches = (sent: string[]) => sent.filter((c) => c.startsWith("go ") || c === "stop");

describe("stopping a search", () => {
  it("interrupts it, and the next search answers with its own result", async () => {
    const fake = fakeEngine(MOVES);
    const engine = await fake.start();
    const stop = new AbortController();
    const stopped = engine.analyse(A, { ...OPTS, signal: stop.signal });
    await settle();
    stop.abort();
    await expect(stopped).rejects.toBeInstanceOf(AnalysisCancelled);
    expect(fake.searching()).toEqual(null);

    const next = engine.analyse(B, OPTS);
    await settle();
    fake.finish();
    expect(await next).toEqual(answer(MOVES[B]));
    expect(searches(fake.sent)).toEqual(["go depth 12", "stop", "go depth 12"]);
  });

  it("is a no-op when no search is running", async () => {
    const fake = fakeEngine(MOVES);
    const engine = await fake.start();
    const stop = new AbortController();
    const done = engine.analyse(A, { ...OPTS, signal: stop.signal });
    await settle();
    fake.finish();
    expect(await done).toEqual(answer(MOVES[A]));
    stop.abort();

    const next = engine.analyse(B, OPTS);
    await settle();
    fake.finish();
    expect(await next).toEqual(answer(MOVES[B]));
    expect(searches(fake.sent)).toEqual(["go depth 12", "go depth 12"]);
  });

  it("asks nothing of the engine once stopped before it starts", async () => {
    const fake = fakeEngine(MOVES);
    const engine = await fake.start();
    const stop = new AbortController();
    stop.abort();
    await expect(engine.analyse(A, { ...OPTS, signal: stop.signal })).rejects.toBeInstanceOf(
      AnalysisCancelled,
    );
    expect(searches(fake.sent)).toEqual([]);
  });

  it("right as its answer arrives, sends no stop, and the next search's answer is its own", async () => {
    const fake = fakeEngine(MOVES);
    const engine = await fake.start();
    const stop = new AbortController();
    const stopped = engine.analyse(A, { ...OPTS, signal: stop.signal });
    await settle();
    fake.finish();
    stop.abort();
    await expect(stopped).rejects.toBeInstanceOf(AnalysisCancelled);

    const next = engine.analyse(B, OPTS);
    await settle();
    fake.finish();
    expect(await next).toEqual(answer(MOVES[B]));
    expect(searches(fake.sent)).toEqual(["go depth 12", "go depth 12"]);
  });

  it("stopped and checked again twice in quick succession, the last search answers with its own", async () => {
    const fake = fakeEngine(MOVES);
    const engine = await fake.start();
    const first = new AbortController();
    const second = new AbortController();
    const one = engine.analyse(A, { ...OPTS, signal: first.signal });
    await settle();
    first.abort();
    const two = engine.analyse(B, { ...OPTS, signal: second.signal });
    second.abort();
    const three = engine.analyse(C, OPTS);
    await expect(one).rejects.toBeInstanceOf(AnalysisCancelled);
    await expect(two).rejects.toBeInstanceOf(AnalysisCancelled);
    await settle();
    fake.finish();
    expect(await three).toEqual(answer(MOVES[C]));
    // The second was stopped while it waited its turn, so it never reached the engine.
    expect(searches(fake.sent)).toEqual(["go depth 12", "stop", "go depth 12"]);
    expect(fake.sent.filter((c) => c.startsWith("position fen "))).toEqual([
      `position fen ${A}`,
      `position fen ${C}`,
    ]);
  });
});
