import {
  Game,
  STANDARD_START,
  shownLoss,
  winChance,
  type Candidate,
  type Engine,
  type MoveVerdict,
  type StopSignal,
} from "@chess-teacher/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canExtend,
  checkWork,
  extendWork,
  runningElsewhere,
  taskRunner,
  tasksAfter,
  type Analyst,
  type AnalysisTasks,
} from "../src/lib/analysis-tasks.ts";

/** A search the test answers when it likes, or fails. */
function pending() {
  let answer: (candidates: Candidate[]) => void = () => {};
  let fail: (err: Error) => void = () => {};
  const promise = new Promise<Candidate[]>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}

/**
 * An analyst whose searches are answered in turn by the test, recording the positions asked and
 * whether each search has been stopped in the engine since.
 */
function analystOf() {
  const searches: ReturnType<typeof pending>[] = [];
  const asked: string[] = [];
  const signals: (StopSignal | undefined)[] = [];
  const stopped = () => signals.map((signal) => signal?.aborted ?? false);
  const engine: Engine = {
    analyse: (fen, opts) => {
      asked.push(fen);
      signals.push(opts.signal);
      const search = pending();
      searches.push(search);
      return search.promise;
    },
    play: () => Promise.reject(new Error("never asked to play")),
  };
  const analyst: Analyst = async () => ({ engine, depth: 12 });
  return { analyst, searches, asked, stopped };
}

/** The page's tasks, as the review keeps them, and what each task's end said. */
function page<T>() {
  let tasks: AnalysisTasks<T> = new Map();
  const runner = taskRunner<T>((event) => (tasks = tasksAfter(tasks, event)));
  const heard: T[] = [];
  return {
    runner,
    heard,
    onDone: (result: T) => heard.push(result),
    tasks: () => tasks,
  };
}

/** Lets every answered search's continuations run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// 2. Nf3 after 1. e4 e5, with the score the save has after it.
const BEFORE = new Game(STANDARD_START, ["e2e4", "e7e5"]).fen;
const MOVE = { fenBefore: BEFORE, index: 2, played: "g1f3", score: -150 };
const C3: Candidate = { move: "b1c3", score: 0, pv: ["b1c3", "g8f6"] };
const KEY = "verdict-0-2";

afterEach(() => vi.restoreAllMocks());

describe("checking a candidate on the device", () => {
  it("runs, then is costly, opening as a costly move does", async () => {
    const { analyst, searches, asked } = analystOf();
    const p = page<MoveVerdict>();
    const done = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    expect(p.tasks().get(KEY)).toEqual({ status: "running", run: 1, progress: 0 });
    searches[0]?.answer([C3]);
    await done;
    const costly: MoveVerdict = {
      kind: "costly",
      index: 2,
      cost: winChance(0) - winChance(-150),
      shown: shownLoss(winChance(0), winChance(-150)),
      best: { move: "b1c3", line: ["b1c3", "g8f6"], score: 0 },
      score: -150,
    };
    expect(p.tasks().get(KEY)).toEqual({ status: "done", result: costly });
    expect(p.heard).toEqual([costly]);
    expect(asked).toEqual([BEFORE]);
  });

  it("is checked and not costly when the search's best move is barely better", async () => {
    const { analyst, searches } = analystOf();
    const p = page<MoveVerdict>();
    const done = p.runner.start(KEY, checkWork(analyst, 3, { ...MOVE, score: -40 }), p.onDone);
    await settle();
    searches[0]?.answer([C3]);
    await done;
    expect(p.tasks().get(KEY)).toEqual({
      status: "done",
      result: {
        kind: "silent",
        index: 2,
        cost: winChance(0) - winChance(-40),
        best: { move: "b1c3", line: ["b1c3", "g8f6"], score: 0 },
      },
    });
  });

  it("is best only when the move played is the search's own", async () => {
    const { analyst, searches } = analystOf();
    const p = page<MoveVerdict>();
    const done = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    searches[0]?.answer([{ move: "g1f3", score: 40, pv: ["g1f3"] }]);
    await done;
    expect(p.tasks().get(KEY)).toEqual({ status: "done", result: { kind: "best", index: 2 } });
  });

  it("fails when the engine does, and can be tried again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { analyst, searches } = analystOf();
    const p = page<MoveVerdict>();
    const failed = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    searches[0]?.fail(new Error("the worker stopped"));
    await failed;
    expect(p.tasks().get(KEY)).toEqual({ status: "failed" });
    expect(p.heard).toEqual([]);

    const again = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    expect(p.tasks().get(KEY)).toEqual({ status: "running", run: 2, progress: 0 });
    searches[1]?.answer([{ move: "g1f3", score: 40, pv: ["g1f3"] }]);
    await again;
    expect(p.tasks().get(KEY)).toEqual({ status: "done", result: { kind: "best", index: 2 } });
  });

  it("is a candidate again once stopped, whatever the search says after", async () => {
    const { analyst, searches } = analystOf();
    const p = page<MoveVerdict>();
    const done = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    p.runner.stop(KEY);
    expect(p.tasks().has(KEY)).toBe(false);
    searches[0]?.answer([C3]);
    await done;
    expect(p.tasks().has(KEY)).toBe(false);
    expect(p.heard).toEqual([]);
  });

  it("takes only the latest search's answer when started again", async () => {
    const { analyst, searches } = analystOf();
    const p = page<MoveVerdict>();
    const first = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    p.runner.stop(KEY);
    const second = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    searches[0]?.answer([C3]);
    await first;
    expect(p.tasks().get(KEY)).toEqual({ status: "running", run: 2, progress: 0 });
    searches[1]?.answer([{ move: "g1f3", score: 40, pv: ["g1f3"] }]);
    await second;
    expect(p.heard).toEqual([{ kind: "best", index: 2 }]);
  });
});

describe("stopping a search in the engine", () => {
  it("stops a check's search when it is stopped, and the earlier one's when started again", async () => {
    const { analyst, stopped } = analystOf();
    const p = page<MoveVerdict>();
    void p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    expect(stopped()).toEqual([false]);
    p.runner.stop(KEY);
    void p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    expect(stopped()).toEqual([true, false]);
    void p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    expect(stopped()).toEqual([true, true, false]);
  });

  it("stops an extension's search when the page is left", async () => {
    const { analyst, stopped } = analystOf();
    const p = page<string[]>();
    void p.runner.start(KEY, extendWork(analyst, { fenBefore: BEFORE, line: ["b1c3"] }), p.onDone);
    await settle();
    p.runner.stopAll();
    expect(stopped()).toEqual([true]);
  });

  it("leaves a finished check's search alone when its move is stopped after", async () => {
    const { analyst, searches, stopped } = analystOf();
    const p = page<MoveVerdict>();
    const done = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    searches[0]?.answer([C3]);
    await done;
    p.runner.stop(KEY);
    p.runner.stopAll();
    expect(stopped()).toEqual([false]);
  });
});

describe("selecting another move", () => {
  const OTHER = "verdict-0-4";

  it("stops the selected move's check and extension, leaving it as it was, to be tried again", async () => {
    const { analyst, searches } = analystOf();
    const checks = page<MoveVerdict>();
    const extensions = page<string[]>();
    const check = checks.runner.start(KEY, checkWork(analyst, 3, MOVE), checks.onDone);
    const extension = extensions.runner.start(
      OTHER,
      extendWork(analyst, { fenBefore: BEFORE, line: ["b1c3"] }),
      extensions.onDone,
    );
    await settle();
    // The move at 4 is selected: the check of the move at 2 stops; its extension goes on.
    expect(runningElsewhere(checks.tasks(), OTHER)).toEqual([KEY]);
    expect(runningElsewhere(extensions.tasks(), OTHER)).toEqual([]);
    for (const key of runningElsewhere(checks.tasks(), OTHER)) checks.runner.stop(key);
    expect(checks.tasks().has(KEY)).toBe(false);
    // Back at the start, nothing is selected: the extension stops too.
    for (const key of runningElsewhere(extensions.tasks(), null)) extensions.runner.stop(key);
    expect(extensions.tasks().has(OTHER)).toBe(false);
    searches[0]?.answer([C3]);
    searches[1]?.answer([{ move: "g8f6", score: 0, pv: ["g8f6"] }]);
    await Promise.all([check, extension]);
    expect(checks.tasks().size).toBe(0);
    expect(checks.heard).toEqual([]);
    expect(extensions.heard).toEqual([]);

    const again = checks.runner.start(KEY, checkWork(analyst, 3, MOVE), checks.onDone);
    await settle();
    searches[2]?.answer([{ move: "g1f3", score: 40, pv: ["g1f3"] }]);
    await again;
    expect(checks.tasks().get(KEY)).toEqual({ status: "done", result: { kind: "best", index: 2 } });
  });

  it("leaves a check that has ended, and a failed one, as they are", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { analyst, searches } = analystOf();
    const p = page<MoveVerdict>();
    const done = p.runner.start(KEY, checkWork(analyst, 3, MOVE), p.onDone);
    const failed = p.runner.start(OTHER, checkWork(analyst, 3, MOVE), p.onDone);
    await settle();
    searches[0]?.answer([C3]);
    searches[1]?.fail(new Error("the worker stopped"));
    await Promise.all([done, failed]);
    expect(runningElsewhere(p.tasks(), null)).toEqual([]);
  });
});

describe("extending a comparison's lines on the device", () => {
  // 2. Nc3 from BEFORE, the end of a stored line, then what the engine sees from there.
  const stored = ["b1c3"];
  const end = new Game(BEFORE, stored).fen;
  const next = ["g8f6", "f1c4", "f8c5", "d2d3"];
  const later = new Game(end, next).fen;
  const after = ["d7d6", "c1e3", "c5e3", "f2e3", "c8e6", "c4e6", "f7e6"];

  it("reports its progress and ends on the longer line", async () => {
    const { analyst, searches, asked } = analystOf();
    const p = page<string[]>();
    const done = p.runner.start(KEY, extendWork(analyst, { fenBefore: BEFORE, line: stored }), p.onDone);
    await settle();
    searches[0]?.answer([{ move: "g8f6", score: 0, pv: next }]);
    await settle();
    expect(p.tasks().get(KEY)).toEqual({ status: "running", run: 1, progress: 4 });
    searches[1]?.answer([{ move: "d7d6", score: 0, pv: after }]);
    await done;
    const line = [...stored, ...next, ...after.slice(0, 6)];
    expect(p.tasks().get(KEY)).toEqual({ status: "done", result: line });
    expect(asked).toEqual([end, later]);
  });

  it("asks nothing more once stopped, and leaves the stored line as it was", async () => {
    const { analyst, searches, asked } = analystOf();
    const p = page<string[]>();
    const done = p.runner.start(KEY, extendWork(analyst, { fenBefore: BEFORE, line: stored }), p.onDone);
    await settle();
    p.runner.stop(KEY);
    searches[0]?.answer([{ move: "g8f6", score: 0, pv: next }]);
    await done;
    expect(asked).toEqual([end]);
    expect(p.tasks().has(KEY)).toBe(false);
    expect(p.heard).toEqual([]);
    expect(stored).toEqual(["b1c3"]);
  });

  it("fails when the engine adds no move, and can be tried again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { analyst, searches } = analystOf();
    const p = page<string[]>();
    const failed = p.runner.start(KEY, extendWork(analyst, { fenBefore: BEFORE, line: stored }), p.onDone);
    await settle();
    searches[0]?.answer([]);
    await failed;
    expect(p.tasks().get(KEY)).toEqual({ status: "failed" });
    expect(p.heard).toEqual([]);

    const again = p.runner.start(KEY, extendWork(analyst, { fenBefore: BEFORE, line: stored }), p.onDone);
    await settle();
    searches[1]?.answer([{ move: "g8f6", score: 0, pv: next }]);
    await settle();
    searches[2]?.answer([]);
    await again;
    expect(p.tasks().get(KEY)).toEqual({ status: "done", result: [...stored, ...next] });
  });

  it("asks nothing more once the page is left", async () => {
    const { analyst, searches, asked } = analystOf();
    const p = page<string[]>();
    const done = p.runner.start(KEY, extendWork(analyst, { fenBefore: BEFORE, line: stored }), p.onDone);
    await settle();
    p.runner.stopAll();
    searches[0]?.answer([{ move: "g8f6", score: 0, pv: next }]);
    await done;
    expect(asked).toEqual([end]);
    expect(p.heard).toEqual([]);
  });
});

describe("when a comparison offers to extend its lines", () => {
  // White can take Black's rook on a2.
  const rooks = "4k3/8/8/8/8/8/r7/R3K3 w - - 0 1";

  it("offers it when the lines end level", () => {
    expect(canExtend(BEFORE, "w", ["b1c3", "g8f6"], ["g1f3", "b8c6"])).toBe(true);
  });

  it("does not when the difference already shows on the board", () => {
    expect(canExtend(rooks, "w", ["a1a2", "e8d7"], ["e1f1", "a2a1"])).toBe(false);
  });

  it("does not when the engine's line ends the game", () => {
    const f3 = new Game(STANDARD_START, ["f2f3", "e7e5", "g2g4"]).fen;
    expect(canExtend(f3, "b", ["d8h4"], ["b8c6"])).toBe(false);
  });
});
