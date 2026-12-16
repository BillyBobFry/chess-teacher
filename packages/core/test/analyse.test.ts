import { describe, expect, it } from "vitest";
import {
  MATE_SCORE,
  SESSION_STATE_VERSION,
  STANDARD_START,
  AnalysisCancelled,
  Game,
  analyseGame,
  isPractisable,
  newSession,
  opponentMove,
  practiceHistory,
  reviewTree,
  stoppedBy,
  startUserTurn,
  upgradeSession,
  userMove,
  type Candidate,
  type Engine,
  type Engines,
  type Lesson,
  type SavedSessionState,
  type SessionState,
} from "../src/index.ts";

/** 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7#: Black blunders into the scholar's mate. */
const SCHOLARS = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];
const at = (moves: string[]) => new Game(STANDARD_START, moves).fen;

/** An opponent that fails the test if it is asked anything. */
const neverAsked = () => Promise.reject(new Error("the opponent was asked"));
const NEVER_ASKED: Engine = { analyse: neverAsked, play: neverAsked };

/**
 * Engines whose analyst sees `lines` in those positions and a level position anywhere else,
 * and no opponent: an imported game's opponent already played its moves.
 */
function engines(lines: Record<string, Candidate[]> = {}): Omit<Engines, "opponent"> {
  const analyst: Engine = {
    analyse: (fen) => {
      const seen = lines[fen];
      if (seen) return Promise.resolve(seen);
      const [move] = new Game(fen).chess.moves({ verbose: true });
      return Promise.resolve(move ? [{ move: move.lan, score: 0, pv: [move.lan] }] : []);
    },
    play: () => Promise.reject(new Error("the analyst doesn't play")),
  };
  return { analyst };
}

/** The analyst sees 3... Nf6 walk into mate, where 3... g6 holds. */
const blunder = (): Record<string, Candidate[]> => ({
  [at(SCHOLARS.slice(0, 5))]: [{ move: "g7g6", score: -30, pv: ["g7g6", "h5f3", "g8f6"] }],
  [at(SCHOLARS.slice(0, 6))]: [{ move: "h5f7", score: MATE_SCORE - 1, pv: ["h5f7"] }],
});

// 3... Nf6?? allows mate; White plays 4. d3 instead. 4... Bb4+?? is chased by 5. c3, which
// reveals that lesson; 5... Ba5 6. Qxf7# then plays the mate the first one awaited.
const LATER = [...SCHOLARS.slice(0, 6), "d2d3", "f8b4", "c2c3", "b4a5", "h5f7"];
const laterLines = () => ({
  ...blunder(),
  [at(LATER.slice(0, 7))]: [{ move: "g7g6", score: -30, pv: ["g7g6"] }],
  [at(LATER.slice(0, 8))]: [{ move: "c2c3", score: 350, pv: ["c2c3", "b4a5", "b2b4"] }],
  // The analyst sees the mate coming after 5. c3, so 5... Ba5 is no new mistake, and fixes nothing.
  [at(LATER.slice(0, 9))]: [{ move: "b4a5", score: -(MATE_SCORE - 2), pv: ["b4a5", "h5f7"] }],
  [at(LATER.slice(0, 10))]: [{ move: "h5f7", score: MATE_SCORE - 1, pv: ["h5f7"] }],
});

const scholars = (moves: string[], e: Omit<Engines, "opponent">) =>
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

  it("needs no opponent: the game's own moves stand in for it", async () => {
    const s = await scholars(SCHOLARS, engines(blunder()));
    expect(s.lessons.length).toBeGreaterThan(0);
    expect(s.moves).toEqual(SCHOLARS);
  });

  it("refuses an illegal move before asking the engine anything", async () => {
    let asked = 0;
    const counting: Omit<Engines, "opponent"> = {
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

  it("keeps the engine's best line for each of the player's moves, as a game played in the app does", async () => {
    const s = await scholars(SCHOLARS, engines(blunder()));
    expect(s.bestLines[5]).toEqual({ move: "g7g6", line: ["g7g6", "h5f3", "g8f6"], score: -30 });
    expect(s.bestLines[1]).toMatchObject({ score: 0 });
    for (const opponents of [0, 2, 4, 6]) expect(s.bestLines[opponents] ?? null).toBeNull();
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

  it("teaches nothing a lesson turned off would have, as a game played here", async () => {
    const start = at(SCHOLARS.slice(0, 6));
    const played = { startFen: start, moves: ["d2d3"], userColour: "w" } as const;
    const on = await analyseGame(played, engines(blunder()));
    expect(on.lessons).toMatchObject([{ concept: "missed_mate", secondary: null }]);
    const off = await analyseGame(played, engines(blunder()), { disabledLessons: ["missed_mate"] });
    expect(off.lessons).toEqual([]);
    expect(off.config.disabledLessons).toEqual(["missed_mate"]);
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
    const cancel = new AbortController();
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
      signal: cancel.signal,
      onProgress: (ply) => {
        if (ply === 2) cancel.abort();
      },
    });
    await expect(run).rejects.toBeInstanceOf(AnalysisCancelled);
    const before = asked;
    await new Promise((r) => setTimeout(r, 0));
    expect(asked).toBe(before);
    // Black's first move is analysed; nothing after the cancel is.
    expect(asked).toBeGreaterThan(0);
  });

  it("stops the engine's search under way once cancelled", async () => {
    const cancel = new AbortController();
    const e = engines(blunder());
    // A search that goes on until stopped, as a deep one does for a while.
    e.analyst = {
      ...e.analyst,
      analyse: (_fen, opts) =>
        new Promise((_resolve, reject) => {
          opts.signal?.addEventListener("abort", () => reject(new AnalysisCancelled()));
          setTimeout(() => cancel.abort(), 0);
        }),
    };
    await expect(
      analyseGame({ startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" }, e, undefined, {
        signal: cancel.signal,
      }),
    ).rejects.toBeInstanceOf(AnalysisCancelled);
  });

  it("keeps a class engine's methods when its searches are made stoppable", async () => {
    // A class instance's methods live on its prototype, as the Stockfish engine's do.
    class Fake implements Engine {
      readonly name = "fake";
      analyse(_fen: string, opts: { signal?: unknown }): Promise<Candidate[]> {
        return Promise.resolve([{ move: this.name, score: opts.signal ? 1 : 0, pv: [] }]);
      }
      play(): Promise<string> {
        return Promise.resolve(this.name);
      }
    }
    const stoppable = stoppedBy(new Fake(), new AbortController().signal);
    expect(await stoppable.play(STANDARD_START, { movetimeMs: 1, history: [] })).toBe("fake");
    expect(await stoppable.analyse(STANDARD_START, { depth: 1, multipv: 1 })).toEqual([
      { move: "fake", score: 1, pv: [] },
    ]);
  });

  it("refuses to start once cancelled", async () => {
    await expect(
      analyseGame({ startFen: STANDARD_START, moves: SCHOLARS, userColour: "b" }, engines(), undefined, {
        signal: AbortSignal.abort(),
      }),
    ).rejects.toBeInstanceOf(AnalysisCancelled);
  });

  it("refuses a start position that isn't one, as it refuses an illegal move", async () => {
    await expect(
      analyseGame({ startFen: "not a fen", moves: ["e2e4"], userColour: "w" }, engines()),
    ).rejects.toThrow(/^Illegal startFen: not a fen$/);
  });

  it("keeps a lesson waiting while another is revealed, so the opponent's later punishment reveals it", async () => {
    const s = await scholars(LATER, engines(laterLines()));
    expect(s.lessons).toMatchObject([
      { ply: 5, status: "triggered", resolvedPly: 11, trigger: { kind: "checkmated" }, deferred: false },
      { ply: 7, status: "triggered", resolvedPly: 9, trigger: { kind: "piece_chased" }, deferred: false },
    ]);
    // Each is a lesson of its own in the review, and can be practised.
    expect(reviewTree(s).items.map((i) => (i.kind === "lesson" ? i.lesson.ply : null))).toEqual([5, 7]);
    expect(s.lessons.every(isPractisable)).toBe(true);
  });

  it("ends a lesson waiting at the end of the game as one the player got away with", async () => {
    // The game stops after 5... Ba5: the mate never came.
    const s = await scholars(LATER.slice(0, -1), engines(laterLines()));
    expect(s.lessons).toMatchObject([
      { ply: 5, status: "expired", resolvedPly: 10, trigger: null },
      { ply: 7, status: "triggered", resolvedPly: 9 },
    ]);
  });

  it("ends a lesson waiting longer than a lesson waits as one the player got away with", async () => {
    const s = await analyseGame(
      { startFen: STANDARD_START, moves: LATER, userColour: "b" },
      engines(laterLines()),
      {
        expiryMoves: 1,
      },
    );
    // Two plies after 3... Nf6 is as long as it waits: it is past that by 5. c3, which reveals the other.
    expect(s.lessons).toMatchObject([
      { ply: 5, status: "expired", resolvedPly: 9 },
      { ply: 7, status: "triggered", resolvedPly: 9 },
    ]);
  });

  /** A pack's rule, firing on `move`. */
  const ruleOn = (move: string): Pick<Engines, "rules"> => ({
    rules: {
      judge: (q) =>
        q.moves.at(-1) === move
          ? [
              {
                rule: "p/look_first",
                packVersion: 1,
                squares: [],
                facts: {},
                text: { "en-GB": { title: "Look first", text: "{move} misses the threat." } },
                engine: "ignored",
                maxPerGame: null,
                advice: null,
              },
            ]
          : [],
    },
  });

  it("keeps a rule's lesson on a move diagnosis taught bound for the review, as a live game does", async () => {
    // A rule fires on 3... Nf6?? too. Its lesson lands on any reply, so 4. d3, which punishes
    // nothing, reveals it: it stays one that happened with another lesson, not one punished.
    const s = await scholars([...SCHOLARS.slice(0, 6), "d2d3"], { ...engines(blunder()), ...ruleOn("g8f6") });
    expect(s.lessons).toMatchObject([
      { ply: 5, source: "diagnosis", status: "expired", resolvedPly: 7 },
      { ply: 5, source: "rule", status: "triggered", resolvedPly: 7, deferred: true },
    ]);
  });

  it("keeps a rule's lesson made while an earlier lesson waited bound for the review, as a live game does", async () => {
    // 5... Ba5 breaks a rule while the mate 3... Nf6 allowed still waits; 6. a3 reveals the rule's lesson.
    const moves = [...LATER.slice(0, -1), "a2a3"];
    const s = await scholars(moves, { ...engines(laterLines()), ...ruleOn("b4a5") });
    expect(s.lessons).toMatchObject([
      { ply: 5, source: "diagnosis", status: "expired", resolvedPly: 11 },
      { ply: 7, source: "diagnosis", status: "triggered", resolvedPly: 9, deferred: false },
      { ply: 9, source: "rule", status: "triggered", resolvedPly: 11, deferred: true },
    ]);
  });
});

describe("one lesson at a time, in a live game", () => {
  /** A live game of `moves` as Black, the opponent playing White's moves of them. */
  async function live(moves: string[], lines: Record<string, Candidate[]>): Promise<SessionState> {
    const replies = moves.filter((_, i) => i % 2 === 0);
    const e: Engines = {
      ...engines(lines),
      opponent: {
        analyse: () => Promise.reject(new Error("the opponent plays its moves as given")),
        play: () => Promise.resolve(replies.shift() ?? ""),
      },
    };
    let s = newSession({ userColour: "b", config: { levelUp: false } });
    for (const move of moves.filter((_, i) => i % 2 === 1)) {
      s = (await opponentMove(s, e)).state;
      s = (await startUserTurn(s, e)).state;
      s = (await userMove(s, move, e)).state;
    }
    return (await opponentMove(s, e)).state;
  }

  it("still sends the lessons waiting to the review once one is revealed", async () => {
    const s = await live(LATER, laterLines());
    expect(s.lessons).toMatchObject([
      { ply: 5, status: "expired", resolvedPly: 9, trigger: null },
      { ply: 7, status: "triggered", resolvedPly: 9, trigger: { kind: "piece_chased" } },
    ]);
  });

  it("sends them to the review when a missed chance goes, as a replay doesn't", async () => {
    // White misses the mate with 4. d3, and 4... a6 takes it away, while a lesson of White's
    // waits to be punished.
    // `startUserTurn` takes a full `Engines`, so this one has an opponent that fails if asked.
    const e: Engines = { ...engines(blunder()), opponent: NEVER_ASKED };
    const played = await analyseGame(
      { startFen: at(SCHOLARS.slice(0, 6)), moves: ["d2d3"], userColour: "w" },
      e,
    );
    const [chance] = played.lessons;
    if (!chance) throw new Error("expected the missed mate");
    const waiting: Lesson = { ...chance, id: 2, kind: "consequence", status: "pending", resolvedPly: null };
    const s: SessionState = {
      ...played,
      moves: ["d2d3", "a7a6"],
      lessons: [{ ...chance, status: "pending", resolvedPly: null }, waiting],
    };
    const statuses = (r: { state: SessionState }) => r.state.lessons.map((l) => l.status);
    expect(statuses(await startUserTurn(s, e))).toEqual(["triggered", "expired"]);
    expect(statuses(await startUserTurn(s, e, false))).toEqual(["triggered", "pending"]);
  });
});
