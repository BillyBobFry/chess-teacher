import {
  DEFAULT_CONFIG,
  Game,
  MISSED_CHANCE,
  STANDARD_START,
  detectMistake,
  newSession,
  turnOf,
  type Lesson,
  type LessonStatus,
} from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { graphMarks, punishingMoves, replayLessons } from "../src/lib/replay.ts";

/** A real lesson, placed by hand: these tests read only where, on which line and how it ended. */
function lesson(
  id: number,
  line: number,
  ply: number,
  status: LessonStatus,
  resolvedPly: number | null,
): Lesson {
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
  return { ...base, id, line, ply, status, resolvedPly };
}

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5
const GAME = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6", "f3g5", "d7d5"];

/** Each lesson's marks: the step after its mistake, and after the move that punished it. */
const marks = (state: Parameters<typeof replayLessons>[0], line: number) =>
  replayLessons(state, line).map(({ lesson, at, punished }) => ({
    id: lesson.id,
    mistake: at + 1,
    punished,
  }));

describe("replayLessons", () => {
  it("marks where a lesson was punished only when it was", () => {
    const state = {
      ...newSession({ userColour: "w" }),
      moves: GAME,
      lessons: [
        lesson(1, 0, 2, "triggered", 4), // 2. Nf3, punished by 2... Nc6
        lesson(2, 0, 4, "expired", 8), // 3. Bc4, never punished
        lesson(3, 0, 6, "fixed", 8), // 4. Ng5, put right
        lesson(4, 0, 6, "pending", null), // still waiting when the game ended
      ],
    };
    expect(marks(state, 0)).toEqual([
      { id: 1, mistake: 3, punished: 4 },
      { id: 2, mistake: 5, punished: null },
      { id: 3, mistake: 7, punished: null },
      { id: 4, mistake: 7, punished: null },
    ]);
  });

  it("marks where a missed chance was gone, as it marks a mistake's punishment", () => {
    const chance: Lesson = { ...lesson(1, 0, 2, "triggered", 6), kind: MISSED_CHANCE };
    const state = { ...newSession({ userColour: "w" }), moves: GAME, lessons: [chance] };
    expect(replayLessons(state, 0)).toEqual([{ lesson: chance, at: 2, punished: 6 }]);
  });

  it("leaves out lessons whose moves were undone", () => {
    const state = {
      ...newSession({ userColour: "w" }),
      moves: GAME,
      lessons: [lesson(1, 0, 2, "rewound", null)],
    };
    expect(marks(state, 0)).toEqual([]);
  });

  it("marks the punishment on another line only where it shares the moves up to it", () => {
    // The game ended on line 1, which went 3... d6 where line 0 went 3... Nf6.
    const tried = GAME.slice(0, 6);
    const state = {
      ...newSession({ userColour: "w" }),
      line: 1,
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "d7d6"],
      branches: [{ id: 0, moves: tried, scores: [], mateLines: [], modes: [], bestLines: [] }],
      lessons: [
        lesson(1, 0, 2, "triggered", 4), // 2. Nf3, punished by 2... Nc6 on both lines
        lesson(2, 0, 4, "triggered", 6), // 3. Bc4, punished by 3... Nf6: only on line 0
      ],
    };
    expect(marks(state, 0)).toEqual([
      { id: 1, mistake: 3, punished: 4 },
      { id: 2, mistake: 5, punished: 6 },
    ]);
    expect(marks(state, 1)).toEqual([
      { id: 1, mistake: 3, punished: 4 },
      { id: 2, mistake: 5, punished: null },
    ]);
  });

  it("counts the steps from the game's start position, not the first move", () => {
    // Set up after 1. e4: the game's moves start with Black's 1... e5, at ply 1.
    const state = {
      ...newSession({ userColour: "w", startFen: new Game(STANDARD_START, ["e2e4"]).fen }),
      moves: GAME.slice(1),
      lessons: [lesson(1, 0, 2, "triggered", 4)], // 2. Nf3, punished by 2... Nc6
    };
    expect(marks(state, 0)).toEqual([{ id: 1, mistake: 2, punished: 3 }]);
  });
});

describe("the replay's marks", () => {
  // As a White player: 2. Nf3 punished by 2... Nc6, and a chance missed at 2. Nf3 gone after 3... Nf6.
  const mistake = lesson(1, 0, 2, "triggered", 4);
  const chance: Lesson = { ...lesson(2, 0, 2, "triggered", 6), kind: MISSED_CHANCE };
  const state = { ...newSession({ userColour: "w" }), moves: GAME, lessons: [mistake, chance] };
  /** Who played the move at `index` in the game's moves. */
  const playedBy = (index: number) => turnOf(new Game(STANDARD_START, GAME.slice(0, index)).fen);

  it("marks the opponent's move that punished a mistake or took a chance away in the move list", () => {
    const punished = punishingMoves(replayLessons(state, 0));
    expect([...punished]).toEqual([
      [3, mistake.kind],
      [5, MISSED_CHANCE],
    ]);
    expect([GAME[3], GAME[5]]).toEqual(["b8c6", "g8f6"]);
    expect([...punished.keys()].map(playedBy)).toEqual(["b", "b"]);
  });

  it("puts the graph's marks after the mistake and after the punishing move, the mistakes' on top", () => {
    expect(graphMarks(replayLessons(state, 0)).map(({ mark, step }) => ({ mark, step }))).toEqual([
      { mark: "punished", step: 4 },
      { mark: "punished", step: 6 },
      { mark: "mistake", step: 3 },
      { mark: "mistake", step: 3 },
    ]);
  });
});
