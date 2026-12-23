import { describe, expect, it } from "vitest";
import {
  CANDIDATE_MIN_LOSS_CP,
  CANDIDATE_MIN_WIN_DROP,
  COSTLY_THRESHOLD,
  EXTEND_PLIES,
  Game,
  MATE_SCORE,
  SESSION_STATE_VERSION,
  STANDARD_START,
  checkMove,
  differenceShows,
  extendLine,
  gameLoss,
  gameLossWithUndone,
  lessonLoss,
  moveCandidates,
  moveVerdicts,
  newSession,
  winChance,
  type AnalyseOptions,
  type BestLine,
  type Branch,
  type Candidate,
  type Engine,
  type SavedSessionState,
  type ShownLoss,
} from "../src/index.ts";

/** 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 */
const MOVES = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "c2c3", "g8f6", "d2d4"];

const best = (move: string, score: number): BestLine => ({ move, line: [move], score });

/**
 * A line of MOVES with White's moves judged as `judged` says, by index: the engine's best move
 * and its score, and the score after the move played. Black's moves have no best line.
 */
function lineWith(judged: Record<number, { best: BestLine | null; score: number | null }>): Branch {
  return {
    id: 0,
    moves: MOVES,
    scores: MOVES.map((_, i) => (judged[i] ? judged[i].score : 0)),
    mateLines: [],
    modes: [],
    bestLines: MOVES.map((_, i) => judged[i]?.best ?? null),
  };
}

const white = { startFen: STANDARD_START, userColour: "w" as const };

/** Every White move the engine's own choice, at an even score. */
const allBest = {
  0: { best: best("e2e4", 30), score: 30 },
  2: { best: best("g1f3", 30), score: 30 },
  4: { best: best("f1c4", 30), score: 30 },
  6: { best: best("c2c3", 30), score: 30 },
  8: { best: best("d2d4", 30), score: 30 },
};

/** The score after a move that loses exactly COSTLY_THRESHOLD points against an even best move. */
const EXACTLY_TEN = -110.1184950104735;

describe("move verdicts", () => {
  it("judges only the player's moves, the engine's own choices as best", () => {
    expect(moveVerdicts(white, lineWith(allBest))).toEqual([
      { kind: "best", index: 0 },
      { kind: "best", index: 2 },
      { kind: "best", index: 4 },
      { kind: "best", index: 6 },
      { kind: "best", index: 8 },
    ]);
  });

  it("judges Black's moves for a player with Black", () => {
    const line = lineWith({});
    line.bestLines = MOVES.map((m, i) => (i % 2 === 1 ? best(m, 0) : null));
    expect(moveVerdicts({ startFen: STANDARD_START, userColour: "b" }, line)).toEqual([
      { kind: "best", index: 1 },
      { kind: "best", index: 3 },
      { kind: "best", index: 5 },
      { kind: "best", index: 7 },
    ]);
  });

  it("calls the engine's move best however its scores differ", () => {
    // The two searches disagree; the move is still the engine's own choice.
    const line = lineWith({ ...allBest, 2: { best: best("g1f3", 200), score: -200 } });
    expect(moveVerdicts(white, line)[1]).toEqual({ kind: "best", index: 2 });
  });

  it("leaves a move of equal value that isn't the engine's choice silent, not best", () => {
    const line = lineWith({ ...allBest, 2: { best: best("b1c3", 30), score: 30 } });
    expect(moveVerdicts(white, line)[1]).toEqual({
      kind: "silent",
      index: 2,
      cost: 0,
      best: best("b1c3", 30),
    });
  });

  it("never costs below 0, when the move played scored better than the engine's", () => {
    const line = lineWith({ ...allBest, 2: { best: best("b1c3", 30), score: 90 } });
    expect(moveVerdicts(white, line)[1]).toEqual({
      kind: "silent",
      index: 2,
      cost: 0,
      best: best("b1c3", 30),
    });
  });

  it("is costly from exactly COSTLY_THRESHOLD points, with what the row and comparison need", () => {
    expect(COSTLY_THRESHOLD).toBe(10);
    const engine: BestLine = { move: "b1c3", line: ["b1c3", "g8f6", "d2d3"], score: 0 };
    const line = lineWith({ ...allBest, 2: { best: engine, score: EXACTLY_TEN } });
    expect(moveVerdicts(white, line)[1]).toEqual({
      kind: "costly",
      index: 2,
      cost: 10,
      shown: { before: 50, after: 40, points: 10 },
      best: engine,
      score: EXACTLY_TEN,
    });
  });

  it("gives a silent move the engine's choice and its line, for its panel, but no figure", () => {
    const engine: BestLine = { move: "b1c3", line: ["b1c3", "g8f6", "d2d3"], score: 0 };
    const verdict = moveVerdicts(white, lineWith({ ...allBest, 2: { best: engine, score: -40 } }))[1];
    expect(verdict).toMatchObject({ kind: "silent", index: 2, best: engine });
    expect(verdict).not.toHaveProperty("shown");
  });

  it("leaves a move just under the threshold silent", () => {
    const line = lineWith({ ...allBest, 2: { best: best("b1c3", 0), score: -110 } });
    const verdict = moveVerdicts(white, line)[1];
    expect(verdict?.kind).toBe("silent");
    expect(verdict?.kind === "silent" && verdict.cost).toBeCloseTo(9.99, 2);
  });

  it("puts mates through winning chances: a slower mate costs next to nothing", () => {
    const slower = lineWith({ ...allBest, 2: { best: best("b1c3", MATE_SCORE - 3), score: MATE_SCORE - 9 } });
    expect(moveVerdicts(white, slower)[1]?.kind).toBe("silent");
    const missed = lineWith({ ...allBest, 2: { best: best("b1c3", MATE_SCORE - 3), score: 0 } });
    const verdict = moveVerdicts(white, missed)[1];
    expect(verdict?.kind === "costly" && Math.round(verdict.cost)).toBe(50);
  });

  it("does not judge a move with no best line or no score", () => {
    const line = lineWith({
      ...allBest,
      2: { best: null, score: 30 },
      4: { best: best("b1c3", 30), score: null },
    });
    expect(moveVerdicts(white, line).slice(1, 3)).toEqual([
      { kind: "notJudged", index: 2 },
      { kind: "notJudged", index: 4 },
    ]);
  });

  it("does not judge a move past the end of the scores", () => {
    const line = lineWith(allBest);
    line.scores = line.scores.slice(0, 8);
    expect(moveVerdicts(white, line).at(-1)).toEqual({ kind: "notJudged", index: 8 });
  });

  it("leaves out the moves of an opening the player chose to start from", () => {
    // The opening's moves have no best lines: they would otherwise be not judged.
    const line = lineWith({ 6: allBest[6], 8: allBest[8] });
    expect(moveVerdicts({ ...white, openingChoice: { id: "italian", plies: 6 } }, line)).toEqual([
      { kind: "best", index: 6 },
      { kind: "best", index: 8 },
    ]);
  });

  it("judges nothing in a line with no best lines, as a game saved before them", () => {
    expect(moveVerdicts(white, lineWith({}))).toEqual([]);
  });

  it("judges a line left behind by its own records", () => {
    const branch: Branch = {
      id: 3,
      moves: ["e2e4", "e7e5", "d1h5"],
      scores: [30, 30, -80],
      mateLines: [],
      modes: [],
      bestLines: [best("e2e4", 30), null, best("g1f3", 30)],
    };
    const [first, second] = moveVerdicts(white, branch);
    expect(first).toEqual({ kind: "best", index: 0 });
    expect(second?.kind).toBe("costly");
    expect(second?.kind === "costly" && second.cost).toBeCloseTo(winChance(30) - winChance(-80), 10);
  });

  it("says a costly move's loss in whole percentages that add up, never under the threshold", () => {
    const shown: ShownLoss[] = [];
    // Scores a centipawn apart either side of even, so every rounding of both percentages occurs.
    for (let bestScore = -400; bestScore <= 400; bestScore += 7)
      for (let after = bestScore - 600; after <= bestScore; after += 1) {
        const line = lineWith({ ...allBest, 2: { best: best("b1c3", bestScore), score: after } });
        const verdict = moveVerdicts(white, line)[1];
        if (verdict?.kind === "costly") shown.push(verdict.shown);
      }
    expect(shown.length).toBeGreaterThan(1000);
    for (const s of shown) {
      expect(s.points).toBeGreaterThanOrEqual(COSTLY_THRESHOLD);
      expect(s.before - s.after).toBe(s.points);
    }
  });

  it("counts a costly move's points between its whole percentages, not from its exact loss", () => {
    // 51.84% and 37.39%: 14.45 points exactly, said as 52% and 37%, so 15 points.
    const line = lineWith({ ...allBest, 2: { best: best("b1c3", 20), score: -140 } });
    const verdict = moveVerdicts(white, line)[1];
    expect(verdict?.kind === "costly" && verdict.shown).toEqual({ before: 52, after: 37, points: 15 });
  });
});

describe("a lesson's own figures", () => {
  const diagnosed = (winBefore: number, winAfter: number) => ({
    source: "diagnosis" as const,
    winBefore,
    winAfter,
  });

  it("are its diagnosed winning chances and the points between them, from the threshold", () => {
    expect(lessonLoss(diagnosed(62, 44))).toEqual({ before: 62, after: 44, points: 18 });
    expect(lessonLoss(diagnosed(60, 50))?.points).toBe(10);
  });

  it("are counted between the whole percentages the lesson's text gives, so they add up", () => {
    // 51.8% and 37.4% are said as 52% and 37%: 15 points, where the exact loss is 14.4.
    expect(lessonLoss(diagnosed(51.8, 37.4))).toEqual({ before: 52, after: 37, points: 15 });
    expect(lessonLoss(diagnosed(50.4, 40.4))).toEqual({ before: 50, after: 40, points: 10 });
  });

  it("are none under the threshold, as a missed mate's can be", () => {
    expect(lessonLoss(diagnosed(99.5, 98.5))).toBeNull();
    expect(lessonLoss(diagnosed(59.6, 49.7))).toBeNull();
  });

  it("say a forced mate as the whole percentage it is, missed or allowed", () => {
    const mate = MATE_SCORE - 3;
    expect(lessonLoss(diagnosed(winChance(mate), winChance(0)))).toEqual({
      before: 100,
      after: 50,
      points: 50,
    });
    expect(lessonLoss(diagnosed(winChance(0), winChance(-mate)))).toEqual({
      before: 50,
      after: 0,
      points: 50,
    });
  });

  it("are none for a lesson with no diagnosed figures", () => {
    expect(lessonLoss({ source: "rule" })).toBeNull();
    expect(lessonLoss({ source: "features" })).toBeNull();
  });
});

describe("a game saved before best lines: its candidates, from the scores alone", () => {
  /** MOVES with these scores after each move; no best lines, as a save before version 12. */
  const oldLine = (scores: (number | null)[]): Branch => ({
    id: 0,
    moves: MOVES,
    scores,
    mateLines: [],
    modes: [],
    bestLines: MOVES.map(() => null),
  });
  /** White's move at index 2 (2. Nf3), after `before` and leaving `after`; the rest level. */
  const at2 = (before: number | null, after: number | null) =>
    oldLine([30, before, after, 30, 30, 30, 30, 30, 30]);
  /** The score at which a move from `score` loses exactly `points` of winning chances. */
  const losing = (score: number, points: number) =>
    -Math.log(100 / (winChance(score) - points) - 1) / 0.00368208;

  it("is a move of the player's that lost 150 centipawns and 10 points of winning chances, by D18's rule", () => {
    expect([CANDIDATE_MIN_LOSS_CP, CANDIDATE_MIN_WIN_DROP]).toEqual([150, 10]);
    expect(moveCandidates(white, at2(0, -150))).toEqual([{ kind: "candidate", index: 2 }]);
    expect(moveCandidates(white, at2(0, -149))).toEqual([]);
  });

  it("is a move from exactly 10 points of winning chances, and not just under", () => {
    // From 400, losing 10 points ends near 248: over 150 centipawns, so only the points decide.
    const exactly = losing(400, 10);
    expect(400 - exactly).toBeGreaterThan(150);
    expect(moveCandidates(white, at2(400, exactly - 0.5))).toEqual([{ kind: "candidate", index: 2 }]);
    expect(moveCandidates(white, at2(400, exactly + 0.5))).toEqual([]);
  });

  it("is not a move that lost pawns but left a won game won", () => {
    // 700 to 520: 180 centipawns, under 6 points of winning chances.
    expect(moveCandidates(white, at2(700, 520))).toEqual([]);
  });

  it("is not a move after which the score rose", () => {
    expect(moveCandidates(white, at2(-300, 200))).toEqual([]);
  });

  it("counts a mate as 1000 centipawns, so a missed mate is one and a slower mate is not", () => {
    expect(moveCandidates(white, at2(MATE_SCORE - 3, 0))).toEqual([{ kind: "candidate", index: 2 }]);
    expect(moveCandidates(white, at2(0, -(MATE_SCORE - 4)))).toEqual([{ kind: "candidate", index: 2 }]);
    expect(moveCandidates(white, at2(MATE_SCORE - 3, MATE_SCORE - 9))).toEqual([]);
  });

  it("needs a score on both sides of the move", () => {
    expect(moveCandidates(white, at2(null, -400))).toEqual([]);
    expect(moveCandidates(white, at2(0, null))).toEqual([]);
    expect(moveCandidates(white, oldLine([30, 0]))).toEqual([]);
    expect(moveCandidates(white, oldLine([]))).toEqual([]);
  });

  it("has no score before the player's first move from the start", () => {
    expect(moveCandidates(white, oldLine([-400, 0, 0, 0, 0, 0, 0, 0, 0]))).toEqual([]);
  });

  it("judges only the player's moves, Black's for a player with Black", () => {
    // Black's 1...e5 and White's 2. Nf3 both lose 400 from their own side's view.
    const line = oldLine([0, -400, -400, 0, 0, 0, 0, 0, 0]);
    expect(
      moveCandidates({ startFen: STANDARD_START, userColour: "b" }, oldLine([0, -400, 0, 0, 0, 0, 0, 0, 0])),
    ).toEqual([{ kind: "candidate", index: 1 }]);
    expect(moveCandidates(white, line)).toEqual([]);
  });

  it("lists every candidate in the order played", () => {
    expect(moveCandidates(white, oldLine([30, 30, -300, -300, -300, -300, -800, -800, -800]))).toEqual([
      { kind: "candidate", index: 2 },
      { kind: "candidate", index: 6 },
    ]);
  });

  it("leaves out the moves of an opening the player chose to start from", () => {
    const line = oldLine([30, 30, -300, -300, -300, -300, -800, -800, -800]);
    expect(moveCandidates({ ...white, openingChoice: { id: "italian", plies: 6 } }, line)).toEqual([
      { kind: "candidate", index: 6 },
    ]);
  });

  it("reads a line left behind by its own scores", () => {
    const branch: Branch = {
      id: 3,
      moves: ["e2e4", "e7e5", "d1h5"],
      scores: [30, 30, -300],
      mateLines: [],
      modes: [],
      bestLines: [null, null, null],
    };
    expect(moveCandidates(white, branch)).toEqual([{ kind: "candidate", index: 2 }]);
  });

  it("finds none in a line with best lines, which has verdicts instead", () => {
    const line = at2(0, -400);
    line.bestLines = MOVES.map((m, i) => (i === 0 ? best(m, 30) : null));
    expect(moveCandidates(white, line)).toEqual([]);
  });
});

/** An engine that answers each position from `lines` (by FEN), and records what it was asked. */
function fakeEngine(lines: Record<string, Candidate[]>) {
  const asked: { fen: string; opts: AnalyseOptions }[] = [];
  const engine: Engine = {
    analyse: async (fen, opts) => {
      asked.push({ fen, opts });
      return lines[fen] ?? [];
    },
    play: () => Promise.reject(new Error("never asked to play")),
  };
  return { engine, asked };
}

/** The position 2. Nf3 was played from, and some of the engine's lines from it. */
const BEFORE_NF3 = new Game(STANDARD_START, MOVES.slice(0, 2)).fen;
const C3_LINE = ["b1c3", "g8f6", "f1c4", "f8c5", "d2d3", "d7d6", "c1e3", "c5e3"];

describe("a move checked by a search on the device", () => {
  const check = (engine: Engine, score: number) =>
    checkMove(engine, { depth: 12, multipv: 3 }, { fenBefore: BEFORE_NF3, index: 2, played: "g1f3", score });

  it("is costly from the threshold, against the search's best move, with its line as a save keeps it", async () => {
    const { engine, asked } = fakeEngine({ [BEFORE_NF3]: [{ move: "b1c3", score: 0, pv: C3_LINE }] });
    expect(await check(engine, -150)).toEqual({
      kind: "costly",
      index: 2,
      cost: winChance(0) - winChance(-150),
      shown: { before: 50, after: 37, points: 13 },
      best: { move: "b1c3", line: C3_LINE.slice(0, 6), score: 0 },
      score: -150,
    });
    expect(asked).toEqual([{ fen: BEFORE_NF3, opts: { depth: 12, multipv: 3 } }]);
  });

  it("is not costly under the threshold, and silent", async () => {
    const { engine } = fakeEngine({ [BEFORE_NF3]: [{ move: "b1c3", score: 0, pv: C3_LINE }] });
    expect(await check(engine, -50)).toEqual({
      kind: "silent",
      index: 2,
      cost: winChance(0) - winChance(-50),
      best: { move: "b1c3", line: C3_LINE.slice(0, 6), score: 0 },
    });
  });

  it("never costs below 0, when the move played scored better than the search's best", async () => {
    const { engine } = fakeEngine({ [BEFORE_NF3]: [{ move: "b1c3", score: 0, pv: C3_LINE }] });
    expect(await check(engine, 80)).toEqual({
      kind: "silent",
      index: 2,
      cost: 0,
      best: { move: "b1c3", line: C3_LINE.slice(0, 6), score: 0 },
    });
  });

  it("is best only when it is the search's own move, whatever the scores", async () => {
    const { engine } = fakeEngine({ [BEFORE_NF3]: [{ move: "g1f3", score: 200, pv: ["g1f3"] }] });
    expect(await check(engine, -300)).toEqual({ kind: "best", index: 2 });
  });

  it("fails when the search finds no move", async () => {
    const { engine } = fakeEngine({});
    await expect(check(engine, -150)).rejects.toThrow();
  });
});

describe("an engine's line extended on the device", () => {
  /** 1. e4 e5 2. Nc3 (the end of the stored line), then the engine's next lines. */
  const stored = ["e2e4", "e7e5", "b1c3"];
  const end = new Game(STANDARD_START, stored).fen;
  const next = ["g8f6", "f1c4", "f8c5", "d2d3", "d7d6", "c1e3"];
  const later = new Game(end, next).fen;
  /** A run never stopped. */
  const GOING = new AbortController().signal;
  const after = ["c5e3", "f2e3", "c8e6", "c4e6", "f7e6", "g1f3", "e8g8"];

  it("goes on from the end of the line, search after search, by EXTEND_PLIES at most", async () => {
    const { engine, asked } = fakeEngine({
      [end]: [{ move: "g8f6", score: 0, pv: next }],
      [later]: [{ move: "c5e3", score: 0, pv: after }],
    });
    const progress: number[] = [];
    const line = await extendLine(
      engine,
      12,
      { fenBefore: STANDARD_START, line: stored },
      {
        progress: (plies) => progress.push(plies),
        signal: GOING,
      },
    );
    expect(EXTEND_PLIES).toBe(10);
    expect(line).toEqual([...stored, ...next, ...after.slice(0, 4)]);
    expect(progress).toEqual([6, 10]);
    expect(asked).toEqual([
      { fen: end, opts: { depth: 12, multipv: 1, signal: GOING } },
      { fen: later, opts: { depth: 12, multipv: 1, signal: GOING } },
    ]);
  });

  it("ends where the engine's line ends", async () => {
    const { engine } = fakeEngine({ [end]: [{ move: "g8f6", score: 0, pv: next }] });
    const line = await extendLine(
      engine,
      12,
      { fenBefore: STANDARD_START, line: stored },
      {
        progress: () => {},
        signal: GOING,
      },
    );
    expect(line).toEqual([...stored, ...next]);
  });

  it("ends at checkmate, asking nothing more", async () => {
    // 1. f3 e5 2. g4 Qh4#: the stored line ends a move before the mate.
    const toMate = ["f2f3", "e7e5", "g2g4"];
    const { engine, asked } = fakeEngine({
      [new Game(STANDARD_START, toMate).fen]: [{ move: "d8h4", score: MATE_SCORE - 1, pv: ["d8h4"] }],
    });
    const line = await extendLine(
      engine,
      12,
      { fenBefore: STANDARD_START, line: toMate },
      {
        progress: () => {},
        signal: GOING,
      },
    );
    expect(line).toEqual([...toMate, "d8h4"]);
    expect(asked.length).toBe(1);
  });

  it("fails when the engine adds no move to the line", async () => {
    const { engine } = fakeEngine({});
    await expect(
      extendLine(
        engine,
        12,
        { fenBefore: STANDARD_START, line: stored },
        {
          progress: () => {},
          signal: GOING,
        },
      ),
    ).rejects.toThrow();
  });

  it("asks no more once stopped", async () => {
    const { engine, asked } = fakeEngine({
      [end]: [{ move: "g8f6", score: 0, pv: next }],
      [later]: [{ move: "c5e3", score: 0, pv: after }],
    });
    const stop = new AbortController();
    await extendLine(
      engine,
      12,
      { fenBefore: STANDARD_START, line: stored },
      {
        progress: () => stop.abort(),
        signal: stop.signal,
      },
    );
    expect(asked.map((a) => a.fen)).toEqual([end]);
  });
});

describe("whether the difference shows on the board at the lines' ends", () => {
  // White can take Black's rook on a2.
  const rooks = "4k3/8/8/8/8/8/r7/R3K3 w - - 0 1";

  it("shows when the engine's line ends a pawn or more better for the player", () => {
    expect(differenceShows(rooks, "w", ["a1a2", "e8d7"], ["e1f1", "a2a1"])).toBe(true);
  });

  it("does not show when the material is level at both ends", () => {
    const pawns = "4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1";
    expect(differenceShows(pawns, "w", ["a2a3", "a7a6"], ["b2b3", "b7b6"])).toBe(false);
  });

  it("compares as many moves of what was played as the engine's line has", () => {
    // The rook falls only on the move after the engine's line ends.
    expect(differenceShows(rooks, "w", ["e1d1"], ["e1d1", "a2a1"])).toBe(false);
  });

  it("shows when either line ends in checkmate", () => {
    const f3 = new Game(STANDARD_START, ["f2f3", "e7e5", "g2g4"]).fen;
    expect(differenceShows(f3, "b", ["d8h4"], ["b8c6"])).toBe(true);
  });
});

describe("a game's average loss per move", () => {
  /** A finished game saved at `version` whose line is `line`; before 12, with no best lines. */
  const saved = (line: Branch, version = SESSION_STATE_VERSION): SavedSessionState => {
    const { bestLines, ...rest } = { ...newSession({ userColour: "w" }), ...line, line: 0, version };
    return version >= 12 ? { ...rest, bestLines } : rest;
  };

  it("is 0 when every move was the engine's own choice", () => {
    expect(gameLoss(saved(lineWith(allBest)))).toEqual({ loss: 0, judged: 5 });
  });

  it("averages what each judged move lost, a best move losing nothing", () => {
    const silent = -40;
    const loss = gameLoss(
      saved(
        lineWith({
          ...allBest,
          2: { best: best("d2d4", 0), score: EXACTLY_TEN },
          4: { best: best("d2d3", 0), score: silent },
        }),
      ),
    );
    expect(loss?.judged).toBe(5);
    expect(loss?.loss).toBeCloseTo((COSTLY_THRESHOLD + winChance(0) - winChance(silent)) / 5);
  });

  it("leaves out the moves the save couldn't judge", () => {
    const line = lineWith({
      ...allBest,
      2: { best: null, score: 30 },
      4: { best: best("d2d4", 0), score: EXACTLY_TEN },
    });
    expect(gameLoss(saved(line))?.judged).toBe(4);
    expect(gameLoss(saved(line))?.loss).toBeCloseTo(COSTLY_THRESHOLD / 4);
  });

  it("has none when no move could be judged", () => {
    expect(gameLoss(saved(lineWith({ 0: { best: null, score: 30 } })))).toBeNull();
  });

  it("has none for a game saved before best lines", () => {
    expect(gameLoss(saved(lineWith(allBest), 11))).toBeNull();
  });
});

describe("a game's average loss per move, with the moves the player undid", () => {
  const saved = (undone: { loss: number; judged: number } | null, version = SESSION_STATE_VERSION) => ({
    ...newSession({ userColour: "w" }),
    ...lineWith(allBest),
    line: 0,
    version,
    undone,
  });

  it("averages the moves undone with those on the line the game ended on", () => {
    // Five best moves on the line, and one undone that lost 30.
    expect(gameLossWithUndone(saved({ loss: 30, judged: 1 }))).toEqual({ loss: 5, judged: 6 });
  });

  it("is the game's own loss when nothing was undone", () => {
    expect(gameLossWithUndone(saved({ loss: 0, judged: 0 }))).toEqual(gameLoss(saved(null)));
  });

  it("has none for a game saved before undone moves were kept", () => {
    expect(gameLossWithUndone(saved(null))).toBeNull();
    expect(gameLossWithUndone(saved({ loss: 30, judged: 1 }, 16))).toBeNull();
  });
});
