import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  SESSION_STATE_VERSION,
  STANDARD_START,
  Game,
  MATE_SCORE,
  OPENING_CHOICES,
  analyseGame,
  detectMistake,
  gameOutcome,
  awaitedHappened,
  balanceOf,
  canTakeBack,
  diagnosisFacts,
  finish,
  hasUserMoved,
  judgeLine,
  lessonFromDossier,
  lessonIndex,
  missesMate,
  missesMaterial,
  newSession,
  openReveal,
  opponentMove,
  plyOf,
  pyRound,
  resign,
  lessonsOnLine,
  levelledMoves,
  levelledStretch,
  lineOf,
  reviewTree,
  rewind,
  settledBalance,
  startUserTurn,
  takeBack,
  upgradeSession,
  userMove,
  userMovesAgo,
  variationSan,
  whereLinesPart,
  winChance,
  type Candidate,
  type Claim,
  type Dossier,
  type LineOutcome,
  type Engine,
  type Engines,
  type Lesson,
  type LessonStatus,
  type ReviewLine,
  type SavedSessionState,
  type SessionState,
  type TeachingConfig,
} from "../src/index.ts";

/** A real lesson, placed by hand: for tests that read only where and on which line it was. */
function lesson(id: number, line: number, ply: number, status: LessonStatus = "triggered"): Lesson {
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
  const base = detectMistake(
    1,
    0,
    fen,
    "f3g5",
    new Game(fen, ["f3g5"]),
    [{ move: "b1c3", score: 30, pv: ["b1c3", "b8c6", "f1c4", "g8f6"] }],
    [{ move: "d8g5", score: 300, pv: ["d8g5", "d2d4", "g5g6"] }],
    DEFAULT_CONFIG,
  );
  if (!base) throw new Error("expected a lesson");
  return { ...base, id, line, ply, status };
}

/** 1. f3 e5 2. g4 Qh4#: Black mates. */
const FOOLS_MATE = ["f2f3", "e7e5", "g2g4", "d8h4"];

describe("pyRound", () => {
  it("rounds like Python's round(), including ties to even", () => {
    expect(pyRound(1.25, 1)).toBe(1.2); // exact tie → even
    expect(pyRound(0.75, 1)).toBe(0.8); // exact tie → even
    expect(pyRound(1.35, 1)).toBe(1.4); // 1.35 is stored slightly above
    expect(pyRound(1.15, 1)).toBe(1.1); // 1.15 is stored slightly below
    expect(pyRound(2.675, 2)).toBe(2.67);
    expect(pyRound(3.1, 1)).toBe(3.1);
  });
});

describe("Game", () => {
  it("ends on fivefold repetition, not threefold", () => {
    const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
    const game = new Game();
    for (let i = 0; i < 2; i++) for (const m of shuffle) game.push(m);
    expect(game.isGameOver()).toBe(false); // threefold: claimable, not automatic
    for (let i = 0; i < 2; i++) for (const m of shuffle) game.push(m);
    expect(game.isGameOver()).toBe(true);
  });
});

describe("variationSan", () => {
  it("formats lines like python-chess", () => {
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    expect(variationSan(start, ["e2e4", "e7e5", "g1f3"])).toBe("1. e4 e5 2. Nf3");
    const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    expect(variationSan(afterE4, ["e7e5", "g1f3"])).toBe("1...e5 2. Nf3");
  });
});

describe("settledBalance", () => {
  it("resolves a pending recapture", () => {
    // 1. e4 d5 2. exd5: white is a pawn up for a moment, but Qxd5 recaptures.
    const fen = "rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2";
    expect(settledBalance(fen, "w")).toBe(0);
    expect(settledBalance(fen, "b")).toBe(0);
  });
});

describe("judgeLine", () => {
  it("credits the first capture of a line that wins a piece, not one cancelled by a later even trade", () => {
    // Black's queen on e7 left the e5 knight to two attackers. 9. Bxe5 wins it; the bishops
    // swapped on d6 later in the line are an even trade.
    const fen = "r3k1nr/pppq1ppp/3b4/3pn3/8/1P2PN2/PBPP2PP/RN1QK2R w KQkq - 0 9";
    const line = ["b2e5", "g8h6", "b1c3", "e8g8", "e1g1", "f7f6", "e5d6", "d7d6"];
    const outcome = judgeLine(fen, line, "w", 0, false);
    expect(outcome.line).toEqual(line);
    expect(outcome.key?.move).toBe("b2e5");
    expect(outcome.key?.took).toBe("n");
  });
});

describe("newSession", () => {
  it("produces plain JSON state", () => {
    const s = newSession({ userColour: "w" });
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe("resign", () => {
  it("finishes the game as resigned", () => {
    const s = resign({ ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"] });
    expect(s.resigned).toBe(true);
    expect(s.lessons.filter((l) => l.status === "pending")).toEqual([]);
  });

  it("keeps the real result of a game already over by the rules", () => {
    const s = resign({ ...newSession({ userColour: "w" }), moves: FOOLS_MATE });
    expect(s.resigned).toBe(false);
    expect(gameOutcome(s)).toBe("lost");
  });
});

describe("gameOutcome", () => {
  it("reads checkmate from the user's side", () => {
    const mated = { ...newSession({ userColour: "w" }), moves: FOOLS_MATE };
    expect(gameOutcome(mated)).toBe("lost");
    expect(gameOutcome({ ...mated, userColour: "b" })).toBe("won");
  });

  it("counts resigning as a loss, and an unrecorded early stop as ended", () => {
    const early = { ...newSession({ userColour: "w" }), moves: ["e2e4"] };
    expect(gameOutcome(resign(early))).toBe("lost");
    expect(gameOutcome(early)).toBe("ended");
  });

  it("is the result a game played elsewhere records, when the board didn't decide it", () => {
    const early = { ...newSession({ userColour: "w" }), moves: ["e2e4"] };
    for (const result of ["won", "drawn", "lost"] as const)
      expect(gameOutcome({ ...early, result })).toBe(result);
    // The board's result stands over a record that says otherwise.
    expect(gameOutcome({ ...newSession({ userColour: "w" }), moves: FOOLS_MATE, result: "won" })).toBe(
      "lost",
    );
  });
});

describe("opponentMove", () => {
  it("scores the opponent's checkmate as lost, without asking the engine", async () => {
    const engine: Engine = {
      analyse: () => Promise.reject(new Error("a finished game needs no analysis")),
      play: () => Promise.resolve("d8h4"),
    };
    const s = { ...newSession({ userColour: "w" }), moves: FOOLS_MATE.slice(0, 3) };
    const r = await opponentMove(s, { analyst: engine, opponent: engine });
    expect(r.state.scores[3]).toBe(-MATE_SCORE);
  });
});

describe("upgradeSession", () => {
  it("gives a version 2 save no evaluations and no resignation", () => {
    const saved: SavedSessionState = { ...newSession({ userColour: "b" }), version: 2, moves: ["e2e4"] };
    delete saved.scores;
    delete saved.resigned;
    const upgraded = upgradeSession(saved);
    expect(upgraded.scores).toEqual([]);
    expect(upgraded.resigned).toBe(false);
    expect(upgraded.version).toBe(SESSION_STATE_VERSION);
  });

  it("puts every lesson of a version 3 save on its one line", () => {
    const unlined: Omit<Lesson, "line"> & { line?: number } = lesson(1, 0, 2);
    delete unlined.line;
    const saved: SavedSessionState = { ...newSession({ userColour: "w" }), version: 3, lessons: [unlined] };
    delete saved.line;
    delete saved.branches;
    const upgraded = upgradeSession(saved);
    expect(upgraded.line).toBe(0);
    expect(upgraded.branches).toEqual([]);
    expect(upgraded.lessons.map((l) => l.line)).toEqual([0]);
  });

  it("drops scores for moves the save no longer has", () => {
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      moves: ["e2e4"],
      scores: [20, -15, 30],
    };
    expect(upgradeSession(saved).scores).toEqual([20]);
  });

  it("gives the lines a version 5 save left behind no evaluations", () => {
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      version: 5,
      line: 1,
      branches: [{ id: 0, moves: ["e2e4"] }],
    };
    expect(upgradeSession(saved).branches).toEqual([
      { id: 0, moves: ["e2e4"], scores: [], mateLines: [], modes: [], bestLines: [null] },
    ]);
  });

  it("gives a version 6 save no mating lines", () => {
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      version: 6,
      moves: ["e2e4"],
      scores: [20],
      line: 1,
      branches: [{ id: 0, moves: ["d2d4"], scores: [10] }],
    };
    delete saved.mateLines;
    const upgraded = upgradeSession(saved);
    expect(upgraded.mateLines).toEqual([]);
    expect(upgraded.branches).toEqual([
      { id: 0, moves: ["d2d4"], scores: [10], mateLines: [], modes: [], bestLines: [null] },
    ]);
  });

  it("knows how the opponent chose none of a version 8 save's moves, and plays on from it", async () => {
    // As version 8 saved it: one mode per opponent's reply, and none on the line left behind.
    const v8: unknown = JSON.parse(`{
      "version": 8,
      "startFen": "${STANDARD_START}",
      "moves": ["e2e4", "e7e5", "g1f3"],
      "userColour": "w",
      "config": ${JSON.stringify(DEFAULT_CONFIG)},
      "lessons": [],
      "opponentModes": ["levelled"],
      "analysis": null,
      "scores": [20, 15, 25],
      "mateLines": [null, null, null],
      "resigned": false,
      "line": 1,
      "branches": [{ "id": 0, "moves": ["d2d4", "d7d5"], "scores": [10, 10], "mateLines": [null, null] }]
    }`);
    const upgraded = upgradeSession(v8 as SavedSessionState);
    expect(upgraded.version).toBe(SESSION_STATE_VERSION);
    expect(upgraded.modes).toEqual([]);
    expect(upgraded.branches.map((b) => b.modes)).toEqual([[]]);
    expect(upgraded).not.toHaveProperty("opponentModes");

    const engine: Engine = { analyse: () => Promise.resolve([]), play: () => Promise.resolve("b8c6") };
    const r = await opponentMove(upgraded, { analyst: engine, opponent: engine });
    expect(r.state.modes).toEqual([null, null, null, "normal"]);
  });

  it("knows none from a save an older version wrote over a newer one", () => {
    // That version kept the newer one's modes, but took moves back and played on without them.
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      version: 8,
      moves: ["d2d4", "d7d5"],
      modes: [null, "levelled", null, "normal"],
    };
    expect(upgradeSession(saved).modes).toEqual([]);
  });

  it("counts each line a version 9 save left behind as a rewind", () => {
    expect(SESSION_STATE_VERSION).toBe(17);
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      version: 9,
      line: 2,
      branches: [
        { id: 0, moves: ["e2e4"], scores: [], mateLines: [], modes: [], bestLines: [] },
        { id: 1, moves: ["d2d4"], scores: [], mateLines: [], modes: [], bestLines: [] },
      ],
    };
    delete saved.rewinds;
    expect(upgradeSession(saved).rewinds).toBe(2);
    // An older version kept a newer save's count, but didn't add its own rewinds to it.
    expect(upgradeSession({ ...saved, rewinds: 0 }).rewinds).toBe(2);
  });

  it("keeps a version 10 save's own count, which an undo past a lesson doesn't add to", () => {
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      line: 1,
      branches: [{ id: 0, moves: ["e2e4"], scores: [], mateLines: [], modes: [], bestLines: [] }],
    };
    expect(upgradeSession(saved).rewinds).toBe(0);
  });

  it("loads a version 10 save started from an opening: undo still stops at the end of its line", () => {
    const italian = OPENING_CHOICES.find((c) => c.id === "italian");
    if (!italian) throw new Error("expected the Italian Game");
    // As version 10 saved it: the opening chosen, as `opening`.
    const v10: unknown = JSON.parse(`{
      "version": 10,
      "startFen": "${STANDARD_START}",
      "moves": ${JSON.stringify(italian.moves)},
      "userColour": "w",
      "config": ${JSON.stringify(DEFAULT_CONFIG)},
      "lessons": [],
      "modes": [],
      "analysis": null,
      "scores": [],
      "mateLines": [],
      "resigned": false,
      "line": 0,
      "branches": [],
      "rewinds": 0,
      "opening": { "id": "italian", "plies": ${italian.moves.length} }
    }`);
    const upgraded = upgradeSession(v10 as SavedSessionState);
    expect(upgraded.version).toBe(SESSION_STATE_VERSION);
    expect(canTakeBack(upgraded)).toBe(false);
    const playedOn = { ...upgraded, moves: [...upgraded.moves, "c2c3", "g8f6"] };
    expect(takeBack(playedOn)?.moves).toEqual(italian.moves);
  });

  it("keeps the opening a version 10 save chose as its opening choice", () => {
    const choice = { id: "italian", plies: 6 };
    const saved: SavedSessionState = { ...newSession({ userColour: "w" }), version: 10, opening: choice };
    const upgraded = upgradeSession(saved);
    expect(upgraded.openingChoice).toEqual(choice);
    expect(upgraded).not.toHaveProperty("opening");
    expect(upgradeSession({ ...newSession({ userColour: "w" }), version: 10 })).not.toHaveProperty(
      "openingChoice",
    );
  });

  it("counts a version 13 save's lessons whose cause the player was asked for as revealed", () => {
    // Version 13 and earlier asked the player to find a lesson's cause: whether they did, null if never asked.
    const asked = (id: number, foundCause: boolean | null) => {
      const { revealed: _revealed, ...l } = lesson(id, 0, 0); // eslint-disable-line @typescript-eslint/no-unused-vars
      return { ...l, foundCause };
    };
    const v13: unknown = JSON.parse(
      JSON.stringify({
        ...newSession({ userColour: "w" }),
        version: 13,
        config: { ...DEFAULT_CONFIG, causeWindow: 5 },
        lessons: [asked(1, true), asked(2, false), asked(3, null)],
      }),
    );
    const upgraded = upgradeSession(v13 as SavedSessionState);
    expect(upgraded.lessons.map((l) => l.revealed)).toEqual([true, true, false]);
    expect(upgraded.lessons[0]).not.toHaveProperty("foundCause");
    expect(upgraded.config).not.toHaveProperty("causeWindow");
  });

  it("trusts no best lines from a save before version 12, on any line", () => {
    // An older version that loaded a newer save kept its best lines, but not in step with its moves.
    const stale = { move: "e2e4", line: ["e2e4"], score: 0 };
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      version: 11,
      moves: ["d2d4", "d7d5"],
      bestLines: [stale, null, stale],
      line: 1,
      branches: [{ id: 0, moves: ["e2e4"], scores: [], mateLines: [], modes: [], bestLines: [null, stale] }],
    };
    const upgraded = upgradeSession(saved);
    expect(upgraded.bestLines).toEqual([null, null]);
    expect(upgraded.branches.map((b) => b.bestLines)).toEqual([[null]]);
    delete saved.bestLines;
    expect(upgradeSession(saved).bestLines).toEqual([null, null]);
  });

  it("keeps a version 12 save's best lines, as many as it has moves", () => {
    const best = { move: "d2d4", line: ["d2d4", "d7d5"], score: 25 };
    const saved: SavedSessionState = {
      ...newSession({ userColour: "w" }),
      moves: ["d2d4"],
      bestLines: [best, null, best],
      line: 1,
      branches: [{ id: 0, moves: ["d2d4"], scores: [], mateLines: [], modes: [], bestLines: [best, best] }],
    };
    const upgraded = upgradeSession(saved);
    expect(upgraded.bestLines).toEqual([best]);
    expect(upgraded.branches.map((b) => b.bestLines)).toEqual([[best]]);
    expect(upgradeSession({ ...saved, moves: ["d2d4", "d7d5"], bestLines: [best] }).bestLines).toEqual([
      best,
      null,
    ]);
  });

  it("forgets the classical check's setting and count, which nothing reads", () => {
    // As earlier saves have them: every config said whether to run the check, and older
    // games counted the lessons it turned down.
    const saved: unknown = JSON.parse(
      JSON.stringify({
        ...newSession({ userColour: "w" }),
        config: { ...DEFAULT_CONFIG, verifyStrategic: true },
        unverified: 1,
      }),
    );
    const upgraded = upgradeSession(saved as SavedSessionState);
    expect(upgraded).not.toHaveProperty("unverified");
    expect(upgraded.config).not.toHaveProperty("verifyStrategic");
    expect(upgraded.config).toEqual(DEFAULT_CONFIG);
  });
});

describe("mating lines", () => {
  /** An engine that sees `lines[fen]` in a position, and a quiet position anywhere else. */
  const engineSeeing = (lines: Record<string, Candidate>): Engines => {
    const engine: Engine = {
      analyse: (fen) => {
        const line = lines[fen];
        return Promise.resolve(line ? [line] : [{ move: "a2a3", score: 20, pv: ["a2a3"] }]);
      },
      play: () => Promise.resolve("a7a6"),
    };
    return { analyst: engine, opponent: engine };
  };
  // 1. e4 e5 2. Bc4 Nc6, and White plays 3. Qh5.
  const italian = ["e2e4", "e7e5", "f1c4", "b8c6"];
  const afterQh5 = new Game(STANDARD_START, [...italian, "d1h5"]).fen;
  // Black to move, mated in two plies: from the side to move's view.
  const mateInOne: Candidate = { move: "g8f6", score: -(MATE_SCORE - 2), pv: ["g8f6", "h5f7"] };
  const played = () =>
    userMove(
      { ...newSession({ userColour: "w" }), moves: italian },
      "d1h5",
      engineSeeing({ [afterQh5]: mateInOne }),
    );

  it("keeps the engine's line after the move that let the player force checkmate", async () => {
    const { state } = await played();
    expect(state.mateLines).toEqual([null, null, null, null, ["g8f6", "h5f7"]]);
    expect(lineOf(state, state.line).mateLines).toEqual(state.mateLines);
  });

  it("keeps the line on the player's turn, and none for an evaluation in pawns", async () => {
    // 1. f3 e5 2. g4, and Black to play Qh4#.
    const fools = { ...newSession({ userColour: "b" }), moves: FOOLS_MATE.slice(0, 3) };
    const fen = new Game(STANDARD_START, fools.moves).fen;
    const mate = { move: "d8h4", score: MATE_SCORE - 1, pv: ["d8h4"] };
    const seen = await startUserTurn(fools, engineSeeing({ [fen]: mate }));
    expect(seen.state.mateLines).toEqual([null, null, ["d8h4"]]);
    const quiet = await startUserTurn(fools, engineSeeing({}));
    expect(quiet.state.mateLines).toEqual([null, null, null]);
  });

  it("goes with the move taken back", async () => {
    const { state } = await played();
    const back = takeBack(state);
    expect(back?.moves).toEqual(italian);
    expect(back?.mateLines).toEqual([null, null, null, null]);
  });

  it("stays with the line left behind by a rewind", () => {
    const line = ["g8f6", "h5f7"];
    const state = {
      ...newSession({ userColour: "w" }),
      moves: [...italian, "d1h5", "a7a6"],
      mateLines: [null, null, null, null, line, null],
      lessons: [{ ...lesson(1, 0, 2), resolvedPly: 5 }],
    };
    const r = rewind(state, 1);
    expect(r.mateLines).toEqual([null, null]);
    expect(lineOf(r, 0).mateLines).toEqual(state.mateLines);
  });
});

describe("best lines", () => {
  // 1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7: longer than a best line keeps.
  const qgd = ["d2d4", "d7d5", "c2c4", "e7e6", "b1c3", "g8f6", "c1g5", "f8e7"];
  const best: Candidate = { move: "d2d4", score: 30, pv: qgd };
  const quiet: Candidate = { move: "a2a3", score: 20, pv: ["a2a3"] };
  /** An engine that sees `best` from the start, a quiet position anywhere else, and replies 1... e5. */
  const engines = (atStart: Candidate[] = [best]): Engines => {
    const engine: Engine = {
      analyse: (fen) => Promise.resolve(fen === STANDARD_START ? atStart : [quiet]),
      play: () => Promise.resolve("e7e5"),
    };
    return { analyst: engine, opponent: engine };
  };
  /** 1. e4 e5 2. Nf3, as the player (White) plays it. */
  const played = async (e = engines()): Promise<SessionState> => {
    let s = newSession({ userColour: "w" });
    s = (await userMove(s, "e2e4", e)).state;
    s = (await opponentMove(s, e)).state;
    return (await userMove(s, "g1f3", e)).state;
  };
  const first = { move: "d2d4", line: qgd.slice(0, 6), score: 30 };
  const second = { move: "a2a3", line: ["a2a3"], score: 20 };

  it("keeps the engine's best move, its first six plies and its score for each of the player's moves", async () => {
    const s = await played();
    expect(s.bestLines).toEqual([first, null, second]);
    expect(lineOf(s, s.line).bestLines).toEqual(s.bestLines);
  });

  it("keeps only the legal start of a stale line, and none where the engine saw nothing", async () => {
    const stale = await played(engines([{ ...best, pv: ["d2d4", "d2d4", "e7e5"] }]));
    expect(stale.bestLines[0]).toEqual({ move: "d2d4", line: ["d2d4"], score: 30 });
    const blind = await played(engines([]));
    expect(blind.bestLines).toEqual([null, null, second]);
  });

  it("goes with the move taken back, and a move played again gets its own", async () => {
    const back = takeBack(await played());
    expect(back?.moves).toEqual(["e2e4", "e7e5"]);
    expect(back?.bestLines).toEqual([first, null]);
    if (!back) throw new Error("expected a move to take back");
    const again = await userMove(back, "b1c3", engines());
    expect(again.state.bestLines).toEqual([first, null, second]);
  });

  it("stays with the line left behind by a rewind, and the new line keeps its own in step", async () => {
    const s = await played();
    const state = { ...s, lessons: [{ ...lesson(1, 0, 2), resolvedPly: 3 }] };
    const r = rewind(state, 1);
    expect(r.moves).toEqual(["e2e4", "e7e5"]);
    expect(r.bestLines).toEqual([first, null]);
    expect(lineOf(r, 0).bestLines).toEqual(s.bestLines);
    const on = await userMove(r, "d2d4", engines());
    expect(on.state.bestLines).toEqual([first, null, second]);
    expect(lineOf(on.state, 0).bestLines).toEqual(s.bestLines);
  });

  /** An analyst that sees `seen` in the positions after those moves, and nothing anywhere else. */
  const analyst = (seen: [string[], Candidate[]][]): Pick<Engines, "analyst"> => {
    const fenAfter = (moves: string[]) => {
      const g = new Game(STANDARD_START);
      for (const m of moves) g.push(m);
      return g.fen;
    };
    const cands = new Map(seen.map(([moves, c]) => [fenAfter(moves), c]));
    const engine: Engine = {
      analyse: (fen) => Promise.resolve(cands.get(fen) ?? []),
      play: () => Promise.reject(new Error("The analyst doesn't play.")),
    };
    return { analyst: engine };
  };

  it("scores a best line from the player's side when they play Black", async () => {
    // After 1. e4 c5 White, to move, is 40 up: 40 down for the player, as their best line's 25.
    const s = await analyseGame(
      { startFen: STANDARD_START, moves: ["e2e4", "c7c5"], userColour: "b" },
      analyst([
        [["e2e4"], [{ move: "e7e5", score: -25, pv: ["e7e5", "g1f3"] }]],
        [["e2e4", "c7c5"], [{ move: "g1f3", score: 40, pv: ["g1f3"] }]],
      ]),
    );
    expect(s.bestLines).toEqual([null, { move: "e7e5", line: ["e7e5", "g1f3"], score: -25 }]);
    expect(s.scores[1]).toBe(-40);
  });

  it("keeps the best line of a move that ends the game", async () => {
    // 1. f3 e5 2. g4 Qh4#, the player Black.
    const fools = ["f2f3", "e7e5", "g2g4", "d8h4"];
    const mate = { move: "d8h4", score: MATE_SCORE - 1, pv: ["d8h4"] };
    const s = await analyseGame(
      { startFen: STANDARD_START, moves: fools, userColour: "b" },
      analyst([[fools.slice(0, 3), [mate]]]),
    );
    expect(s.bestLines).toEqual([null, null, null, { move: "d8h4", line: ["d8h4"], score: MATE_SCORE - 1 }]);
  });
});

describe("detectMistake", () => {
  /** The user (to move in `fen`) plays `move`; the engine's lines are given by hand. */
  const detect = (
    fen: string,
    move: string,
    best: Candidate,
    reply: Candidate,
    cfg: TeachingConfig = DEFAULT_CONFIG,
  ) => detectMistake(1, 0, fen, move, new Game(fen, [move]), [best], [reply], cfg);

  it("teaches a free piece left on the board as a missed chance, not a blunder", () => {
    // Black's queen on g5 is attacked by the knight on f3 and undefended.
    const fen = "rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
    const lesson = detect(
      fen,
      "h2h3",
      { move: "f3g5", score: 900, pv: ["f3g5", "f8e7", "d2d4", "g8f6"] },
      { move: "g5g6", score: -50, pv: ["g5g6", "b1c3", "b8c6"] },
    );
    expect(lesson).toMatchObject({ feature: "material", kind: "missed_chance", principle: "free_material" });
  });

  it("teaches losing a piece as a consequence", () => {
    // Ng5 walks into the queen on d8.
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
    const lesson = detect(
      fen,
      "f3g5",
      { move: "b1c3", score: 30, pv: ["b1c3", "b8c6", "f1c4", "g8f6"] },
      { move: "d8g5", score: 300, pv: ["d8g5", "d2d4", "g5g6"] },
    );
    expect(lesson).toMatchObject({ feature: "material", kind: "consequence", principle: "hanging" });
  });

  it("teaches losing a piece as a blunder even when the line wins it back later", () => {
    // From a real game: Ne5 allows Qa5+, which wins the bishop on a3. The engine's line only
    // gets the material back at the end, with Nc4 and Nd6+.
    const fen = "rn1qkb1r/pp2pp1p/2p3p1/5b2/3Pp3/BP2PN2/P1P2PPP/R2QKB1R w KQkq - 0 8";
    const lesson = detect(
      fen,
      "f3e5",
      { move: "f3d2", score: 50, pv: ["f3d2", "h7h5", "c2c3", "b8d7", "d1c2", "e7e5", "a3f8", "e8f8"] },
      { move: "d8a5", score: 157, pv: ["d8a5", "d1d2", "a5a3", "e5c4", "a3a6", "c4d6", "e7d6"] },
    );
    expect(lesson).toMatchObject({ feature: "material", kind: "consequence", principle: "safety" });
  });

  it("teaches a recapture that leaves another pawn hanging as a blunder", () => {
    // From a real game: cxd4 wins the pawn back, but leaves b4 to the bishop.
    const fen = "rnbqkb1r/pp1p1ppp/4pn2/8/1P1p4/2P1PN2/P2N1PPP/R1BQKB1R w KQkq - 0 7";
    const lesson = detect(
      fen,
      "c3d4",
      { move: "e3d4", score: 40, pv: ["e3d4", "b7b6", "f1d3", "c8b7", "e1g1", "f8e7", "a2a4"] },
      { move: "f8b4", score: 81, pv: ["f8b4", "f1d3", "e8g8", "a2a3", "b4c3", "a1b1"] },
    );
    expect(lesson).toMatchObject({ feature: "material", kind: "consequence", principle: "hanging" });
  });

  describe("the lower bar for strategic lessons", () => {
    // Pushing rook pawns while the better line develops, for a gap of only 0.5 pawns.
    const atMove = (n: number) => `rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 ${n}`;
    const best: Candidate = {
      move: "g1f3",
      score: 50,
      pv: ["g1f3", "b8c6", "f1c4", "g8f6", "b1c3", "f8c5", "d2d3", "d7d6"],
    };
    const reply: Candidate = {
      move: "b8c6",
      score: 0,
      pv: ["b8c6", "a3a4", "g8f6", "h2h3", "f8c5", "h3h4", "d7d6"],
    };

    it("teaches a small strategic mistake", () => {
      const lesson = detect(atMove(4), "a2a3", best, reply);
      expect(lesson).not.toBeNull();
      expect(lesson?.feature).not.toBe("material");
    });

    it("doesn't apply in the first moves of the game", () => {
      expect(detect(atMove(2), "a2a3", best, reply)).toBeNull();
    });

    it("doesn't apply when it's set to the normal threshold", () => {
      const cfg = { ...DEFAULT_CONFIG, strategicThreshold: DEFAULT_CONFIG.threshold };
      expect(detect(atMove(4), "a2a3", best, reply, cfg)).toBeNull();
    });
  });
});

describe("credit for material lessons", () => {
  it("goes to the review when a later bad move leaves material to be taken, even in a lost position", async () => {
    // 2. Ng5 hangs the knight (a lesson), Black doesn't take, then 3. Nxf7 drops it for a pawn
    // in a position the engine already calls lost, so 3. Nxf7 isn't taught itself.
    const game = new Game("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2");
    const lines = new Map<string, Candidate[]>();
    lines.set(game.fen, [{ move: "b1c3", score: 30, pv: ["b1c3", "b8c6", "f1c4", "g8f6"] }]);
    game.push("f3g5");
    lines.set(game.fen, [{ move: "d8g5", score: 300, pv: ["d8g5", "d2d4", "g5g6"] }]);
    game.push("b8c6");
    lines.set(game.fen, [{ move: "g5f3", score: -600, pv: ["g5f3", "d7d5"] }]);
    game.push("g5f7");
    lines.set(game.fen, [{ move: "e8f7", score: 700, pv: ["e8f7", "d2d4"] }]);
    const engine = {
      analyse: (fen: string) => Promise.resolve(lines.get(fen) ?? []),
      play: () => Promise.resolve("b8c6"),
    };
    const engines: Engines = { analyst: engine, opponent: engine };

    let s = newSession({ userColour: "w", startFen: game.startFen, config: { levelUp: false } });
    s = (await userMove(s, "f3g5", engines)).state;
    s = (await opponentMove(s, engines)).state;
    expect(s.lessons.map((l) => l.status)).toEqual(["pending"]);
    s = (await userMove(s, "g5f7", engines)).state;
    expect(s.lessons.map((l) => l.status)).toEqual(["superseded"]);
  });
});

describe("a test game", () => {
  // 2. Ng5 hangs the knight to 2... Qxg5; at the player's level, the opponent plays `reply`.
  const start = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
  const engines = (reply: string): Engines => {
    const game = new Game(start);
    const lines = new Map<string, Candidate[]>();
    lines.set(game.fen, [{ move: "b1c3", score: 30, pv: ["b1c3", "b8c6", "f1c4", "g8f6"] }]);
    game.push("f3g5");
    lines.set(game.fen, [{ move: "d8g5", score: 300, pv: ["d8g5", "d2d4", "g5g6"] }]);
    const engine = {
      analyse: (fen: string) => Promise.resolve(lines.get(fen) ?? []),
      play: () => Promise.resolve(reply),
    };
    return { analyst: engine, opponent: engine };
  };
  const blundered = async (mode: "standard" | "test", reply: string) => {
    const s = newSession({ userColour: "w", startFen: start, config: { easy: true }, mode });
    return userMove(s, "f3g5", engines(reply));
  };

  it("is a standard game unless asked for, and says it is a test game in its save", () => {
    expect(newSession({ userColour: "w" }).mode).toBeUndefined();
    expect(newSession({ userColour: "w", mode: "test" }).mode).toBe("test");
  });

  it("has an opponent that never levels up to punish a mistake", async () => {
    const standard = await opponentMove((await blundered("standard", "b8c6")).state, engines("b8c6"));
    expect([standard.move, standard.mode]).toEqual(["d8g5", "levelled"]);
    const test = await opponentMove((await blundered("test", "b8c6")).state, engines("b8c6"));
    expect([test.move, test.mode]).toEqual(["b8c6", "normal"]);
    expect(test.state.lessons.map((l) => l.status)).toEqual(["pending"]);
  });

  it("says nothing while it is played, but keeps its lessons for the review", async () => {
    const standard = await blundered("standard", "d8g5");
    expect(standard.events.map((e) => e.kind)).toEqual(["created", "warning"]);
    const made = await blundered("test", "d8g5");
    expect(made.events).toEqual([]);
    expect(made.state.lessons.map((l) => l.status)).toEqual(["pending"]);
    // The opponent at the player's level takes the knight: the lesson lands, unannounced.
    const replied = await opponentMove(made.state, engines("d8g5"));
    expect(replied.events).toEqual([]);
    expect(replied.state.lessons).toMatchObject([{ status: "triggered", deferred: false }]);
    const next = await startUserTurn(replied.state, engines("d8g5"));
    expect(next.events).toEqual([]);
    expect(finish(next.state).lessons.map((l) => l.status)).toEqual(["triggered"]);
  });

  it("keeps a mistake still waiting when another lesson lands, as a game played elsewhere does", async () => {
    // Made on the latest move (as `one lesson at a time` has it), so too recent to land yet.
    const waiting = lesson(2, 0, plyOf(start) + 1, "pending");
    const { state } = await blundered("test", "d8g5");
    const s = { ...state, lessons: [...state.lessons, waiting] };
    const replied = await opponentMove(s, engines("d8g5"));
    expect(replied.state.lessons.map((l) => l.status)).toEqual(["triggered", "pending"]);
  });

  it("can't be taken back or rewound", async () => {
    const { state } = await opponentMove((await blundered("test", "d8g5")).state, engines("d8g5"));
    expect(canTakeBack(state)).toBe(false);
    expect(takeBack(state)).toBeNull();
    expect(() => rewind(state, 1)).toThrow();
  });
});

describe("reviewTree", () => {
  type Shape = number | { from: number; move: string | undefined; items: Shape[] };
  const shape = (line: ReviewLine): Shape[] =>
    line.items.map((i) =>
      i.kind === "lesson"
        ? i.lesson.id
        : { from: i.line.from, move: i.line.firstMove?.san, items: shape(i.line) },
    );

  it("hangs each line left behind off the line played next, with lessons where their mistakes were", () => {
    const state = {
      ...newSession({ userColour: "w" }),
      // The game ended on line 3. Line 0 went 3. Bb5 where line 3 went 3. Bc4; line 1 went
      // 2. d4 and line 2 went 1... c5, which has no lessons.
      line: 3,
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"],
      branches: [
        {
          id: 0,
          moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"],
          scores: [],
          mateLines: [],
          modes: [],
          bestLines: [],
        },
        { id: 1, moves: ["e2e4", "e7e5", "d2d4"], scores: [], mateLines: [], modes: [], bestLines: [] },
        { id: 2, moves: ["e2e4", "c7c5"], scores: [], mateLines: [], modes: [], bestLines: [] },
      ],
      lessons: [
        lesson(1, 0, 0), // on line 0, but on the moves it shares with the game's line
        lesson(2, 0, 4),
        lesson(3, 1, 2),
        lesson(4, 3, 4),
        lesson(5, 3, 2, "rewound"), // undone: not reviewed
      ],
    };
    expect(shape(reviewTree(state))).toEqual([
      1,
      { from: 2, move: "d4", items: [3] },
      // Played before the game's 3. Bc4, so it comes first.
      { from: 4, move: "Bb5", items: [2] },
      4,
    ]);
  });

  it("puts two tries from the same move side by side, oldest first", () => {
    const state = {
      ...newSession({ userColour: "w" }),
      line: 2,
      moves: ["e2e4", "e7e5", "f1c4"],
      branches: [
        { id: 0, moves: ["e2e4", "e7e5", "f1b5"], scores: [], mateLines: [], modes: [], bestLines: [] },
        { id: 1, moves: ["e2e4", "e7e5", "d1h5"], scores: [], mateLines: [], modes: [], bestLines: [] },
      ],
      lessons: [lesson(1, 0, 2), lesson(2, 1, 2)],
    };
    expect(shape(reviewTree(state))).toEqual([
      { from: 2, move: "Bb5", items: [1] },
      { from: 2, move: "Qh5", items: [2] },
    ]);
  });

  it("is a plain list for a game that was never rewound", () => {
    const state = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5"], lessons: [lesson(2, 0, 0)] };
    expect(shape(reviewTree(state))).toEqual([2]);
  });

  it("hangs a try that parts with the game's first move off the start", () => {
    const state = {
      ...newSession({ userColour: "w" }),
      line: 1,
      moves: ["e2e4", "e7e5"],
      branches: [{ id: 0, moves: ["d2d4", "d7d5"], scores: [], mateLines: [], modes: [], bestLines: [] }],
      lessons: [lesson(1, 0, 0)],
    };
    expect(shape(reviewTree(state))).toEqual([{ from: 0, move: "d4", items: [1] }]);
  });
});

describe("balanceOf", () => {
  it("reads a score as pawns ahead or behind, or a forced mate in the mating side's moves", () => {
    expect(balanceOf(150)).toEqual({ kind: "pawns", pawns: 1.5 });
    expect(balanceOf(-40)).toEqual({ kind: "pawns", pawns: -0.4 });
    expect(balanceOf(MATE_SCORE - 3)).toEqual({ kind: "mate", moves: 2, winning: true });
    expect(balanceOf(-(MATE_SCORE - 1))).toEqual({ kind: "mate", moves: 1, winning: false });
    expect(balanceOf(MATE_SCORE)).toEqual({ kind: "mate", moves: 0, winning: true });
  });
});

describe("lessonsOnLine", () => {
  // The game ended on line 1; line 0 went 2. Bb5 where line 1 went 2. Bc4.
  const state = {
    ...newSession({ userColour: "w" }),
    line: 1,
    moves: ["e2e4", "e7e5", "f1c4", "g8f6"],
    branches: [
      { id: 0, moves: ["e2e4", "e7e5", "f1b5", "a7a6"], scores: [], mateLines: [], modes: [], bestLines: [] },
    ],
    lessons: [
      lesson(1, 0, 0), // on the moves both lines share
      lesson(2, 0, 2), // 2. Bb5: only line 0's
      lesson(3, 1, 2), // 2. Bc4: only line 1's
      lesson(4, 1, 0, "rewound"), // undone: not reviewed
    ],
  };
  const ids = (line: number) => lessonsOnLine(state, line).map((l) => l.id);

  it("finds the lessons whose mistake was played on a line, whichever line recorded them", () => {
    expect(ids(1)).toEqual([1, 3]);
    expect(ids(0)).toEqual([1, 2]);
  });

  it("counts a lesson's place in the moves from the game's start position, not the first move", () => {
    // Set up after 1. e4: the game's moves start with Black's 1... e5, at ply 1.
    const game = {
      ...newSession({ userColour: "w", startFen: new Game(STANDARD_START, ["e2e4"]).fen }),
      moves: ["e7e5", "g1f3"],
      lessons: [lesson(1, 0, 2), lesson(2, 0, 3)], // 2. Nf3, the game's second move; one past the end
    };
    expect(lessonsOnLine(game, 0).map((l) => l.id)).toEqual([1]);
  });
});

describe("where lines part", () => {
  it("is the first move two lines differ on, or where the shorter ends", () => {
    expect(whereLinesPart(["e2e4", "e7e5", "g1f3"], ["e2e4", "e7e5", "f1c4"])).toBe(2);
    expect(whereLinesPart(["e2e4"], ["d2d4"])).toBe(0);
    expect(whereLinesPart(["e2e4", "e7e5"], ["e2e4", "e7e5", "g1f3"])).toBe(2);
    expect(whereLinesPart(["e2e4", "e7e5", "g1f3"], ["e2e4"])).toBe(1);
    expect(whereLinesPart(["e2e4", "e7e5"], ["e2e4", "e7e5"])).toBe(2);
    expect(whereLinesPart([], ["e2e4"])).toBe(0);
  });
});

describe("lessonIndex", () => {
  it("is the number of moves played from the game's start position before the mistake", () => {
    expect(lessonIndex(newSession({ userColour: "w" }), lesson(1, 0, 4))).toBe(4);
    // Set up after 1. e4: the game's first move, Black's 1... e5, is ply 1.
    const fen = new Game(STANDARD_START, ["e2e4"]).fen;
    expect(lessonIndex(newSession({ userColour: "b", startFen: fen }), lesson(1, 0, 1))).toBe(0);
    expect(lessonIndex(newSession({ userColour: "w", startFen: fen }), lesson(1, 0, 2))).toBe(1);
  });
});

describe("missesMaterial", () => {
  it("counts a feature lesson on material whether it was missed or lost, and no other feature", () => {
    const base = lesson(1, 0, 0);
    if (base.source !== "features") throw new Error("expected a feature lesson");
    expect(missesMaterial({ ...base, feature: "material" })).toBe(true);
    expect(missesMaterial({ ...base, feature: "king_safety" })).toBe(false);
    expect(missesMate({ ...base, feature: "material" })).toBe(false);
  });
});

describe("levelledMoves and levelledStretch", () => {
  /** A lesson that ended at `resolvedPly`, costing `gap` centipawns. */
  const ended = (id: number, line: number, ply: number, resolvedPly: number, gap = 300): Lesson => ({
    ...lesson(id, line, ply, "expired"),
    resolvedPly,
    bestScore: 30,
    userScore: 30 - gap,
  });
  // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. c3 d6, the player as White.
  const MOVES = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6", "d2d3", "f8c5", "c2c3", "d7d6"];
  const game = (lessons: Lesson[], modes: SessionState["modes"]): SessionState => ({
    ...newSession({ userColour: "w" }),
    moves: MOVES,
    lessons,
    modes,
  });
  const ids = (moves: Map<number, Lesson | null>) => [...moves].map(([at, l]) => [at, l?.id ?? null]);

  it("gives each move the opponent played at full strength, with the lesson it was pursuing", () => {
    // 2. Nf3 was pursued until the reply 3... Nf6 revealed it; 4. d3 until the game ended.
    const first = ended(1, 0, 2, 6);
    const second = ended(2, 0, 6, 10);
    const state = game(
      [first, second],
      [null, "normal", null, "levelled", null, "levelled", null, "normal", null, "levelled"],
    );
    expect(ids(levelledMoves(state, 0))).toEqual([
      [3, 1],
      [5, 1],
      [9, 2],
    ]);
    expect(levelledStretch(state, first)).toEqual({ count: 2, first: 2, last: 3 });
    expect(levelledStretch(state, second)).toEqual({ count: 1, first: 5, last: 5 });
  });

  it("names the biggest of two pending lessons only when the save shows it was being pursued", () => {
    const modes: SessionState["modes"] = [null, "normal", null, "normal", null, "levelled", null, "levelled"];
    const big = ended(1, 0, 2, 8, 500);
    const small = ended(2, 0, 4, 8, 200);
    const state = game([big, small], modes);
    expect(ids(levelledMoves(state, 0))).toEqual([
      [5, 1],
      [7, 1],
    ]);
    expect(levelledStretch(state, big)).toEqual({ count: 2, first: 3, last: 4 });
    expect(levelledStretch(state, small)).toBeNull();

    // Bound for the review: it may have been when the reply came, or only later. No telling.
    const deferred = { ...big, deferred: true };
    const unsure = game([deferred, small], modes);
    expect(ids(levelledMoves(unsure, 0))).toEqual([
      [5, null],
      [7, null],
    ]);
    expect(levelledStretch(unsure, deferred)).toBeNull();
  });

  // The game ended on line 1, 3. Bb5; line 0 went 3. Bc4, and 3... Nf6 revealed 3. Bc4.
  // 2. Nf3, on the moves both share, was pursued on both, and ended on line 1.
  const branched = (shared: Lesson, own: Lesson): SessionState => ({
    ...newSession({ userColour: "w" }),
    line: 1,
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6"],
    modes: [null, "normal", null, "levelled", null, "levelled"],
    branches: [
      {
        id: 0,
        moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6", "d2d3"],
        scores: [],
        mateLines: [],
        modes: [null, "normal", null, "levelled", null, "levelled"],
        bestLines: [],
      },
    ],
    lessons: [shared, own],
  });

  it("reads a line left behind by its own moves", () => {
    const own = ended(2, 0, 4, 6, 500);
    const state = branched(ended(1, 1, 2, 6, 200), own);
    expect(ids(levelledMoves(state, 1))).toEqual([
      [3, 1],
      [5, 1],
    ]);
    expect(ids(levelledMoves(state, 0))).toEqual([
      [3, 1],
      [5, 2],
    ]);
    expect(levelledStretch(state, own)).toEqual({ count: 1, first: 3, last: 3 });

    // Bigger, but how it fared on line 0 after the lines parted isn't saved.
    const unknown = branched(ended(1, 1, 2, 6, 900), ended(2, 0, 4, 6, 500));
    expect(ids(levelledMoves(unknown, 0))).toEqual([
      [3, 1],
      [5, null],
    ]);
  });

  it("finds none where the save didn't record how the opponent chose its moves", () => {
    const pursued = ended(1, 0, 2, 10);
    // The records can stop short of the moves: those past the end are unknown.
    expect(ids(levelledMoves(game([pursued], [null, "normal", null, "levelled"]), 0))).toEqual([[3, 1]]);
    // Version 8 kept one per opponent's move, which the upgrade drops; earlier versions none.
    const saved: SavedSessionState = { ...game([pursued], []), version: 8, opponentModes: ["levelled"] };
    const old = upgradeSession(saved);
    expect(ids(levelledMoves(old, 0))).toEqual([]);
    expect(levelledStretch(old, pursued)).toBeNull();
    // A line the save doesn't have.
    expect(ids(levelledMoves(old, 7))).toEqual([]);
  });
});

describe("one lesson at a time", () => {
  // White doesn't take the hanging queen (3. h3), then Black moves it away: the chance has gone.
  const fen = "rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
  const missed = detectMistake(
    1,
    0,
    fen,
    "h2h3",
    new Game(fen, ["h2h3"]),
    [{ move: "f3g5", score: 900, pv: ["f3g5", "f8e7", "d2d4", "g8f6"] }],
    [{ move: "g5g6", score: -50, pv: ["g5g6", "b1c3", "b8c6"] }],
    DEFAULT_CONFIG,
  );
  const afterChance = new Game(fen, ["h2h3", "g5g6"]);
  const quiet: Candidate[] = [{ move: "b1c3", score: -50, pv: ["b1c3", "b8c6", "d2d3"] }];
  const quietEngine = { analyse: () => Promise.resolve(quiet), play: () => Promise.resolve("b1c3") };
  const chanceGone = async (lessons: Lesson[]) => {
    if (missed?.kind !== "missed_chance") throw new Error("expected a missed chance");
    const s = { ...newSession({ userColour: "w", startFen: fen }), moves: ["h2h3", "g5g6"] };
    const r = await startUserTurn(
      { ...s, lessons: [missed, ...lessons] },
      { analyst: quietEngine, opponent: quietEngine },
    );
    return r.state.lessons;
  };

  it("sends a chance that went on the move another lesson was shown to the review", async () => {
    const shownNow: Lesson = { ...lesson(2, 0, afterChance.ply - 4), resolvedPly: afterChance.ply };
    expect((await chanceGone([]))[0]).toMatchObject({ status: "triggered", deferred: false });
    expect((await chanceGone([shownNow]))[0]).toMatchObject({ status: "triggered", deferred: true });
  });

  it("sends mistakes still waiting to be punished to the review once a lesson is shown", async () => {
    // A missed chance is shown: the opponent stops pursuing the blunder still pending.
    const waiting = lesson(2, 0, afterChance.ply - 2, "pending");
    expect((await chanceGone([waiting]))[1]).toMatchObject({
      status: "expired",
      resolvedPly: afterChance.ply,
    });

    // A blunder is punished (2. Ng5 Qxg5): the other one pending goes to the review with it.
    const start = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
    const punished = lesson(1, 0, plyOf(start), "pending");
    // Made on the latest move, so too recent for its own punishment to have landed yet.
    const tooRecent = lesson(2, 0, plyOf(start) + 1, "pending");
    const engine = { analyse: () => Promise.resolve([]), play: () => Promise.resolve("d8g5") };
    const s = {
      ...newSession({ userColour: "w", startFen: start, config: { levelUp: false } }),
      moves: ["f3g5"],
      lessons: [punished, tooRecent],
    };
    const r = await opponentMove(s, { analyst: engine, opponent: engine });
    expect(r.state.lessons).toMatchObject([
      { status: "triggered", deferred: false },
      { status: "expired", resolvedPly: plyOf(start) + 2 },
    ]);
  });
});

describe("hasUserMoved", () => {
  it("is true once the player has moved, and not before", () => {
    const s = newSession({ userColour: "w" });
    expect(hasUserMoved(s)).toBe(false);
    expect(hasUserMoved({ ...s, moves: ["e2e4"] })).toBe(true);
  });

  it("counts only Black's moves for a player who plays Black from a Black-to-move start", () => {
    const start = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const black = newSession({ userColour: "b", startFen: start });
    expect(hasUserMoved(black)).toBe(false);
    expect(hasUserMoved({ ...black, moves: ["e7e5"] })).toBe(true);
    // The same move is the opponent's for a player who plays White.
    const white = newSession({ userColour: "w", startFen: start });
    expect(hasUserMoved({ ...white, moves: ["e7e5"] })).toBe(false);
  });
});

describe("rewind", () => {
  it("reopens lessons resolved by the moves going, and keeps the line's own outcomes on it", () => {
    const resolved = (l: Lesson, resolvedPly: number): Lesson => ({ ...l, resolvedPly });
    const state = {
      ...newSession({ userColour: "w" }),
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"],
      lessons: [
        resolved(lesson(1, 0, 0, "fixed"), 3), // fixed by a move that goes
        resolved(lesson(2, 0, 2), 4), // rewound to
        resolved(lesson(3, 0, 4, "fixed"), 5), // made and fixed on the line left behind
      ],
    };
    const r = rewind(state, 2);
    const byId = (id: number) => r.lessons.find((l) => l.id === id);
    expect(r.branches).toEqual([
      {
        id: 0,
        moves: state.moves,
        scores: state.scores,
        mateLines: state.mateLines,
        modes: state.modes,
        bestLines: state.bestLines,
      },
    ]);
    expect(byId(1)).toMatchObject({ status: "pending", resolvedPly: null, line: r.line });
    expect(byId(2)).toMatchObject({ status: "triggered", line: 0 });
    expect(byId(3)).toMatchObject({ status: "fixed", line: 0 });
  });

  it("counts each rewind the player chose, but not an undo, even one past a lesson shown", () => {
    const state = {
      ...newSession({ userColour: "w" }),
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"],
      // Revealed on the last move, so an undo goes back past it too.
      lessons: [{ ...lesson(1, 0, 2), resolvedPly: 5 }],
    };
    expect(state.rewinds).toBe(0);
    const once = rewind(state, 1);
    expect(once.rewinds).toBe(1);
    const replayed = {
      ...once,
      moves: state.moves,
      lessons: [...once.lessons, { ...lesson(2, once.line, 2), resolvedPly: 4 }],
    };
    expect(rewind(replayed, 2).rewinds).toBe(2);
    const undone = takeBack(state);
    expect(undone?.branches).toHaveLength(1);
    expect(undone?.rewinds).toBe(0);
  });

  it("goes back no further than the end of an opening the game started from", () => {
    const italian = OPENING_CHOICES.find((c) => c.id === "italian");
    if (!italian) throw new Error("expected the Italian Game");
    const start = newSession({ userColour: "w", openingChoice: italian });
    const state = {
      ...start,
      moves: [...start.moves, "c2c3", "g8f6", "d2d3", "d7d6"],
      lessons: [{ ...lesson(1, 0, italian.moves.length), resolvedPly: italian.moves.length + 4 }],
    };
    expect(rewind(state, 1).moves).toEqual(italian.moves);
  });
});

describe("what going back undoes", () => {
  /**
   * 1. e4 e5 2. Nf3 Nc6, played as White: 1. e4 the engine's own choice, 2. Nf3 costly against
   * 2. d4, so it is the move a take-back undoes first.
   */
  const COSTLY = -200;
  const played = (): SessionState => ({
    ...newSession({ userColour: "w" }),
    moves: ["e2e4", "e7e5", "g1f3", "b8c6"],
    scores: [30, 30, COSTLY, COSTLY],
    bestLines: [
      { move: "e2e4", line: ["e2e4"], score: 30 },
      null,
      { move: "d2d4", line: ["d2d4"], score: 30 },
      null,
    ],
  });
  const nf3Lost = winChance(30) - winChance(COSTLY);

  it("starts a game with nothing taken back or undone", () => {
    const s = newSession({ userColour: "w" });
    expect(s.takebacks).toBe(0);
    expect(s.undone).toEqual({ loss: 0, judged: 0 });
  });

  it("counts each take-back, but not a rewind", () => {
    const once = takeBack(played());
    expect(once?.takebacks).toBe(1);
    expect(once?.rewinds).toBe(0);
    expect(once && takeBack(once)?.takebacks).toBe(2);
    const state = { ...played(), lessons: [{ ...lesson(1, 0, 2), resolvedPly: 3 }] };
    expect(rewind(state, 1).takebacks).toBe(0);
  });

  it("keeps what the player's moves taken back lost, each move once", () => {
    const once = takeBack(played());
    if (!once) throw new Error("expected a move to take back");
    expect(once.undone?.judged).toBe(1);
    expect(once.undone?.loss).toBeCloseTo(nf3Lost);
    // 1. e4 was the engine's choice: undone, it loses nothing but still counts.
    const twice = takeBack(once);
    expect(twice?.undone?.judged).toBe(2);
    expect(twice?.undone?.loss).toBeCloseTo(nf3Lost);
  });

  it("keeps what a rewind's moves lost, as well as the line it leaves behind", () => {
    const state = { ...played(), lessons: [{ ...lesson(1, 0, 2), resolvedPly: 3 }] };
    const r = rewind(state, 1);
    expect(r.moves).toEqual(["e2e4", "e7e5"]);
    expect(r.undone?.judged).toBe(1);
    expect(r.undone?.loss).toBeCloseTo(nf3Lost);
    expect(lineOf(r, 0).moves).toEqual(state.moves);
  });

  it("leaves out a move undone before its score came, which can't be judged", () => {
    const back = takeBack({ ...played(), scores: [30, 30] });
    expect(back?.undone).toEqual({ loss: 0, judged: 0 });
  });

  it("knows neither for a game saved before they were kept, and goes on not knowing", () => {
    const v16: SavedSessionState = { ...played(), version: 16, rewinds: 2 };
    delete (v16 as { takebacks?: unknown }).takebacks;
    delete (v16 as { undone?: unknown }).undone;
    const upgraded = upgradeSession(v16);
    expect(upgraded.takebacks).toBeNull();
    expect(upgraded.undone).toBeNull();
    expect(upgraded.rewinds).toBe(2);
    const back = takeBack(upgraded);
    expect(back?.takebacks).toBeNull();
    expect(back?.undone).toBeNull();
    // Brought up to date and saved again, it still says it doesn't know.
    expect(upgradeSession(JSON.parse(JSON.stringify(back)) as SavedSessionState).takebacks).toBeNull();
  });

  it("keeps both through a save of this version", () => {
    const back = takeBack(played());
    const again = upgradeSession(JSON.parse(JSON.stringify(back)) as SavedSessionState);
    expect(again.takebacks).toBe(1);
    expect(again.undone).toEqual(back?.undone);
  });
});

describe("diagnosed lessons", () => {
  // 1. e4 e5, and White to play.
  const fenBefore = new Game(STANDARD_START, ["e2e4", "e7e5"]).fen;
  const line = (moves: string[]): LineOutcome => ({
    line: moves,
    side: "b",
    mates: false,
    balanceEnd: 0,
    captures: [],
    key: null,
    motifs: [],
  });
  const dossier = (d: Pick<Dossier, "userMove" | "kind" | "claims" | "concept">): Dossier => ({
    fenBefore,
    user: "w",
    bestMove: "g1f3",
    winBefore: 54,
    winAfter: 24,
    balanceBefore: 0,
    secondary: null,
    ...d,
  });
  const after = (moves: string[]) => new Game(fenBefore, moves);
  const SCORES = { best: 40, user: -300 };

  it("says whether it is about material or a forced mate the player missed", () => {
    const about = (kind: Dossier["kind"]) => {
      const l = lessonFromDossier(
        1,
        0,
        dossier({ userMove: "h2h4", kind, claims: [], concept: null }),
        SCORES,
        DEFAULT_CONFIG,
      );
      return { material: missesMaterial(l), mate: missesMate(l) };
    };
    expect(about("misses_material")).toEqual({ material: true, mate: false });
    expect(about("misses_mate")).toEqual({ material: false, mate: true });
    expect(about("loses_material")).toEqual({ material: false, mate: false });
    expect(about("mated")).toEqual({ material: false, mate: false });
    expect(about("positional")).toEqual({ material: false, mate: false });
  });

  it("waits for the material to fall, not just to be attacked", () => {
    const lost: Claim = { kind: "punishment", outcome: line(["b8a6"]), lost: 3 };
    const lesson = lessonFromDossier(
      1,
      0,
      dossier({ userMove: "f1a6", kind: "loses_material", claims: [lost], concept: null }),
      SCORES,
      DEFAULT_CONFIG,
    );
    expect(awaitedHappened(lesson, after(["f1a6", "d7d6"]), "d7d6")).toBe(false);
    expect(awaitedHappened(lesson, after(["f1a6", "b8a6"]), "b8a6")).toBe(true);
  });

  it("is revealed after the opponent's reply when no event shows the mistake", () => {
    const lesson = lessonFromDossier(
      1,
      0,
      dossier({
        userMove: "h2h4",
        kind: "positional",
        claims: [{ kind: "punishment", outcome: line(["g8f6"]), lost: 0 }],
        concept: null,
      }),
      SCORES,
      DEFAULT_CONFIG,
    );
    expect(awaitedHappened(lesson, after(["h2h4", "g8f6"]), "g8f6")).toBe(true);
  });

  it("shows a claim's line as far as the capture it says wins", () => {
    // After 2. d3: the bishop takes the knight on c3 on the seventh ply of Black's line.
    const moves = ["b8c6", "g1f3", "g8f6", "b1c3", "f8b4", "c1d2", "b4c3", "d2c3"];
    const outcome: LineOutcome = {
      ...line(moves),
      key: { index: 6, move: "b4c3", by: "b", piece: "b", square: "c3", took: "n" },
    };
    const lesson = lessonFromDossier(
      1,
      0,
      dossier({
        userMove: "d2d3",
        kind: "loses_material",
        claims: [{ kind: "punishment", outcome, lost: 3 }],
        concept: null,
      }),
      SCORES,
      DEFAULT_CONFIG,
    );
    const [punishment] = diagnosisFacts(lesson).claims;
    expect(punishment).toMatchObject({ kind: "punishment", wins: { piece: "n", square: "c3" } });
    expect(punishment && "line" in punishment ? punishment.line : "").toMatch(/Bxc3$/);
  });

  it("waits for the event that shows its own concept", () => {
    // Their threat (...Qh4) and their chasing reply (...Nf6 hitting the queen on e4) are both
    // predicted; the lesson is about lost time, so the chase is what reveals it.
    const claims: Claim[] = [
      { kind: "threat", outcome: line(["d8h4"]), wins: 1, swing: 25, ignored: true },
      { kind: "tempo", move: "g8f6", target: "e4", by: "opponent" },
    ];
    const lesson = lessonFromDossier(
      1,
      0,
      dossier({ userMove: "d1h5", kind: "positional", claims, concept: "lost_time" }),
      SCORES,
      DEFAULT_CONFIG,
    );
    expect(lesson.awaits).toEqual({ kind: "move", move: "g8f6", why: "chase", target: "e4" });
  });
});

describe("a missed checkmate", () => {
  // White mates with Re8# or Rd8#. 1. h3 lets Black cover the back rank with Rb8, though White
  // stays a rook and a bishop up.
  const start = "6k1/5ppp/8/8/8/8/1r3PPP/2BRR1K1 w - - 0 1";
  const at = (moves: string[]) => new Game(start, moves).fen;
  const mates = (move: string): Candidate[] => [{ move, score: MATE_SCORE - 1, pv: [move] }];
  const lines: Record<string, Candidate[]> = {
    [start]: mates("e1e8"),
    [at(["h2h3"])]: [{ move: "b2b8", score: -900, pv: ["b2b8", "c1e3"] }],
    // 1... Rb3 leaves the back rank again; 1... Rb8 covers it.
    [at(["h2h3", "b2b3"])]: mates("e1e8"),
    [at(["h2h3", "b2b8"])]: [{ move: "c1e3", score: 900, pv: ["c1e3"] }],
  };
  /** The analyst sees `lines`; the opponent at the player's level replies `reply`. */
  const engines = (reply: string, seen: Record<string, Candidate[]> = lines): Engines => ({
    analyst: { analyse: (fen) => Promise.resolve(seen[fen] ?? []), play: () => Promise.reject(new Error()) },
    opponent: { analyse: () => Promise.reject(new Error()), play: () => Promise.resolve(reply) },
  });
  const missed = async (reply: string) =>
    (await userMove(newSession({ userColour: "w", startFen: start }), "h2h3", engines(reply))).state;

  it("is taught as a missed chance when the move leaves no mate, even well ahead", async () => {
    const s = await missed("b2b8");
    expect(s.lessons).toMatchObject([{ kind: "missed_chance", mistake: "misses_mate", status: "pending" }]);
  });

  it("is titled as the player's own mate, not one against them", async () => {
    const s = await missed("b2b8");
    expect(s.lessons[0]).toMatchObject({ concept: "missed_mate" });
  });

  it("isn't taught when the move still leaves a forced mate, only a slower one", async () => {
    // Two rooks against a boxed-in king: after 1. h3 the mate takes longer, but it is still there.
    const fen = "7k/6pp/p7/P7/8/8/5PPP/3RR1K1 w - - 0 1";
    const slower = {
      [fen]: [{ move: "e1e8", score: MATE_SCORE - 1, pv: ["e1e8"] }],
      [new Game(fen, ["h2h3"]).fen]: [{ move: "h7h6", score: -(MATE_SCORE - 6), pv: ["h7h6"] }],
    };
    const r = await userMove(newSession({ userColour: "w", startFen: fen }), "h2h3", engines("h7h6", slower));
    expect(r.state.lessons).toEqual([]);
  });

  it("doesn't level the opponent up: it plays its own move", async () => {
    // The analyst's move would be 1... Rb8, a levelled-up opponent's choice.
    const s = await missed("b2b3");
    expect(s.lessons.map((l) => l.status)).toEqual(["pending"]);
    const r = await opponentMove(s, engines("b2b3"));
    expect(r.move).toBe("b2b3");
    expect(r.mode).toBe("normal");
    expect(r.state.modes).toEqual([null, "normal"]);
  });

  it("is shown once the opponent's reply has covered the mate", async () => {
    const replied = (await opponentMove(await missed("b2b8"), engines("b2b8"))).state;
    const r = await startUserTurn(replied, engines("b2b8"));
    expect(r.events).toEqual([{ kind: "chanceGone", lessonId: 1 }]);
    expect(r.state.lessons[0]).toMatchObject({ status: "triggered", trigger: { kind: "chance_gone" } });
  });

  it("counts any move that still mates as taking the chance, not only the engine's", async () => {
    let s = (await opponentMove(await missed("b2b3"), engines("b2b3"))).state;
    s = (await startUserTurn(s, engines("b2b3"))).state;
    expect(s.lessons[0]?.status).toBe("pending");
    // The engine's move is Re8#; Rd8# mates as well.
    const r = await userMove(s, "d1d8", engines("b2b3"));
    expect(r.events).toContainEqual({ kind: "fixed", lessonId: 1 });
    expect(r.state.lessons[0]?.status).toBe("fixed");
  });
});

describe("revealing a lesson", () => {
  // 1. e4 e5 2. Nf3 Nc6: the player (White) has made two moves and the opponent replied to both.
  const state = { ...newSession({ userColour: "w" }), moves: ["e2e4", "e7e5", "g1f3", "b8c6"] };

  it("counts how many of the player's own moves ago a lesson's mistake was", () => {
    expect(userMovesAgo(state, lesson(1, 0, 2))).toBe(1);
    expect(userMovesAgo(state, lesson(1, 0, 0))).toBe(2);
  });

  it("shows the lesson straight away and records it as revealed, leaving the state it was given alone", () => {
    const s = { ...state, lessons: [lesson(1, 0, 0), lesson(2, 0, 2)] };
    const r = openReveal(s, 1);
    expect(r.reveal).toEqual({ lessonId: 1 });
    expect(r.state.lessons.map((l) => l.revealed)).toEqual([true, false]);
    expect(s.lessons.map((l) => l.revealed)).toEqual([false, false]);
  });
});
