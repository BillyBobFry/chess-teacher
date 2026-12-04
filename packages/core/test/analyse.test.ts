import { describe, expect, it } from "vitest";
import {
  MATE_SCORE,
  SESSION_STATE_VERSION,
  STANDARD_START,
  AnalysisCancelled,
  Game,
  analyseGame,
  isPractisable,
  practiceHistory,
  reviewTree,
  upgradeSession,
  type Candidate,
  type Engine,
  type Engines,
  type SavedSessionState,
} from "../src/index.ts";

/** 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7#: Black blunders into the scholar's mate. */
const SCHOLARS = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];
const at = (moves: string[]) => new Game(STANDARD_START, moves).fen;

/**
 * Engines whose analyst sees `lines` in those positions and a level position anywhere else,
 * and whose opponent fails the test if it is asked anything: an imported game's opponent
 * already played its moves.
 */
function engines(lines: Record<string, Candidate[]> = {}): Engines & { opponentCalls: number } {
  const analyst: Engine = {
    analyse: (fen) => {
      const seen = lines[fen];
      if (seen) return Promise.resolve(seen);
      const [move] = new Game(fen).chess.moves({ verbose: true });
      return Promise.resolve(move ? [{ move: move.lan, score: 0, pv: [move.lan] }] : []);
    },
    play: () => Promise.reject(new Error("the analyst doesn't play")),
  };
  const e = {
    analyst,
    opponentCalls: 0,
    opponent: {
      analyse: () => {
        e.opponentCalls += 1;
        return Promise.reject(new Error("an imported game's opponent doesn't move"));
      },
      play: () => {
        e.opponentCalls += 1;
        return Promise.reject(new Error("an imported game's opponent doesn't move"));
      },
    },
  };
  return e;
}

/** The analyst sees 3... Nf6 walk into mate, where 3... g6 holds. */
const blunder = (): Record<string, Candidate[]> => ({
  [at(SCHOLARS.slice(0, 5))]: [{ move: "g7g6", score: -30, pv: ["g7g6", "h5f3", "g8f6"] }],
  [at(SCHOLARS.slice(0, 6))]: [{ move: "h5f7", score: MATE_SCORE - 1, pv: ["h5f7"] }],
});

const scholars = (moves: string[], e: Engines) =>
  analyseGame({ startFen: STANDARD_START, moves, userColour: "b" }, e);

describe("analyseGame", () => {
  it("teaches the blunder at its move, revealed by the reply really played", async () => {
    const s = await scholars(SCHOLARS, engines(blunder()));
    expect(s.lessons).toMatchObject([
      {
        ply: 5,
        userMove: "g8f6",
        bestMove: "g7g6",
        status: "triggered",
        resolvedPly: 7,
        trigger: { kind: "checkmated" },
      },
    ]);
  });

  it("keeps a mistake the opponent didn't punish for the review, as one the player got away with", async () => {
    // 4. d3 instead of the mate, and the game stops there.
    const s = await scholars([...SCHOLARS.slice(0, 6), "d2d3"], engines(blunder()));
    expect(s.lessons).toMatchObject([{ ply: 5, status: "expired", trigger: null }]);
  });

  it("finds nothing to teach in a game the engine sees no mistake in", async () => {
    const s = await scholars(SCHOLARS, engines());
    expect(s.lessons).toEqual([]);
  });

  it("never asks the opponent for a move", async () => {
    const e = engines(blunder());
    await scholars(SCHOLARS, e);
    expect(e.opponentCalls).toBe(0);
  });

  it("refuses an illegal move before asking the engine anything", async () => {
    let asked = 0;
    const counting: Engines = {
      ...engines(),
      analyst: {
        analyse: () => {
          asked += 1;
          return Promise.resolve([]);
        },
        play: () => Promise.reject(new Error()),
      },
    };
    // 2... Nc6 is played twice.
    await expect(scholars(["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "b8c6"], counting)).rejects.toThrow(
      /b8c6/,
    );
    await expect(scholars([...SCHOLARS, "e8e7"], counting)).rejects.toThrow(/e8e7/);
    expect(asked).toBe(0);
  });

  it("gives a finished game that saves and reads back like one played in the app", async () => {
    const s = await scholars(SCHOLARS, engines(blunder()));
    expect(s).toMatchObject({
      version: SESSION_STATE_VERSION,
      moves: SCHOLARS,
      userColour: "b",
      rewinds: 0,
      branches: [],
      resigned: false,
    });
    expect(s.modes.every((m) => m === null)).toBe(true);
    expect(s.lessons.filter((l) => l.status === "pending")).toEqual([]);
    expect(upgradeSession(JSON.parse(JSON.stringify(s)) as SavedSessionState)).toEqual(s);
  });

  it("gives lessons the review and practice can use", async () => {
    const s = await scholars(SCHOLARS, engines(blunder()));
    const [lesson] = s.lessons;
    if (!lesson) throw new Error("expected a lesson");
    expect(reviewTree(s).items).toEqual([{ kind: "lesson", lesson }]);
    expect(isPractisable(lesson)).toBe(true);
    expect(practiceHistory(s, lesson)).toEqual({ start: STANDARD_START, moves: SCHOLARS.slice(0, 5) });
  });

  it("analyses the player's moves as White too", async () => {
    // From the position after 3. Qh5 Nf6??, White to play the mate it was given.
    const start = at(SCHOLARS.slice(0, 6));
    const s = await analyseGame({ startFen: start, moves: ["d2d3"], userColour: "w" }, engines(blunder()));
    expect(s.lessons).toMatchObject([{ ply: 6, userMove: "d2d3", bestMove: "h5f7", kind: "missed_chance" }]);
  });

  it("closes a missed chance the opponent's last move took away", async () => {
    // White misses the mate with 4. d3, and the game stops after Black's reply, which the
    // analyst sees leaving White no mate.
    const start = at(SCHOLARS.slice(0, 6));
    const s = await analyseGame(
      { startFen: start, moves: ["d2d3", "a7a6"], userColour: "w" },
      engines(blunder()),
    );
    expect(s.lessons).toMatchObject([
      {
        ply: 6,
        kind: "missed_chance",
        status: "triggered",
        resolvedPly: 8,
        trigger: { kind: "chance_gone" },
      },
    ]);
  });

  it("analyses at the depth the caller asks for", async () => {
    const depths: number[] = [];
    const e = engines(blunder());
    const analyse = e.analyst.analyse;
    e.analyst = {
      ...e.analyst,
      analyse: (fen, opts) => {
        depths.push(opts.depth);
        return analyse(fen, opts);
      },
    };
    await analyseGame({ startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" }, e, {
      analysisDepth: 22,
    });
    // The diagnosis keeps its own depths (DIAGNOSE_CONFIG); the turn's analysis is the caller's.
    expect(depths).toContain(22);
  });

  it("reports its progress after each move, ending at the last", async () => {
    const seen: [number, number][] = [];
    await analyseGame(
      { startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" },
      engines(blunder()),
      undefined,
      { onProgress: (ply, total) => seen.push([ply, total]) },
    );
    expect(seen).toEqual(SCHOLARS.map((_, i) => [i + 1, SCHOLARS.length]));
  });

  it("stops at the next move once cancelled, asking the engine nothing more", async () => {
    const cancel = { aborted: false };
    let asked = 0;
    const e = engines(blunder());
    const analyse = e.analyst.analyse;
    e.analyst = {
      ...e.analyst,
      analyse: (fen, opts) => {
        asked += 1;
        return analyse(fen, opts);
      },
    };
    const run = analyseGame({ startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" }, e, undefined, {
      signal: cancel,
      onProgress: (ply) => {
        if (ply === 2) cancel.aborted = true;
      },
    });
    await expect(run).rejects.toBeInstanceOf(AnalysisCancelled);
    const before = asked;
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toBe(before);
    // Black's first move is analysed; nothing after the cancel is.
    expect(asked).toBeGreaterThan(0);
  });

  it("refuses to start once cancelled", async () => {
    await expect(
      analyseGame({ startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" }, engines(), undefined, {
        signal: { aborted: true },
      }),
    ).rejects.toBeInstanceOf(AnalysisCancelled);
  });

  it("refuses a start position that isn't one, as it refuses an illegal move", async () => {
    await expect(
      analyseGame({ startFen: "not a fen", moves: ["e2e4"], userColour: "w" }, engines()),
    ).rejects.toThrow(/^Illegal startFen: not a fen$/);
  });

  // A known limitation (ADR 0003): a replay keeps the live game's one lesson at a time, so a
  // lesson still waiting when another is revealed ends as one the player got away with, even
  // though the real opponent punishes it later. Unpacing replays should change this test.
  it("expires a waiting lesson once another is revealed, even if the opponent punishes it later", async () => {
    // 3... Nf6?? allows mate; White plays 4. d3 instead. 4... Bb4+?? is chased by 5. c3,
    // which reveals that lesson; 5... Ba5 6. Qxf7# then plays the mate the first one awaited.
    const moves = [...SCHOLARS.slice(0, 6), "d2d3", "f8b4", "c2c3", "b4a5", "h5f7"];
    const s = await scholars(
      moves,
      engines({
        ...blunder(),
        [at(moves.slice(0, 7))]: [{ move: "g7g6", score: -30, pv: ["g7g6"] }],
        [at(moves.slice(0, 8))]: [{ move: "c2c3", score: 350, pv: ["c2c3", "b4a5", "b2b4"] }],
      }),
    );
    expect(s.lessons).toMatchObject([
      { ply: 5, status: "expired", resolvedPly: 9, trigger: null },
      { ply: 7, status: "triggered", resolvedPly: 9, trigger: { kind: "piece_chased" } },
    ]);
  });
});
