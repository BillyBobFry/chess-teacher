import type { Lesson, RuleLesson } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { lineMoves } from "../src/lib/moves.ts";
import { replayArrows, replayArrowsCaption, type ReplayLesson } from "../src/lib/replay.ts";
import { shownLesson } from "./lesson-fixture.ts";

const FEN = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
const PLAYED = "f3g5";
/** The step the lessons' mistake is played from. */
const AT = 2;

const YOURS = { from: "f3", to: "g5", kind: "yours" };
const better = (from: string, to: string) => ({ from, to, kind: "better" });

const lesson = (bestMove: string, fen = FEN, played = PLAYED) => shownLesson(fen, played, bestMove);

/** A pack rule's lesson on the same move, whose rule asks the engine or ignores it. */
const ruleLesson = (engine: RuleLesson["engine"], bestMove: string): RuleLesson => ({
  source: "rule",
  rule: "chess-teacher/opening/early_queen",
  packVersion: 1,
  squares: [],
  facts: {},
  text: { "en-GB": { title: "Develop first", text: "A piece moved twice." } },
  engine,
  id: 2,
  line: 0,
  ply: 2,
  userColour: "w",
  fenBefore: FEN,
  userMove: PLAYED,
  bestMove,
  bestScore: 0,
  userScore: 0,
  kind: "consequence",
  userLine: [PLAYED],
  bestLine: [bestMove],
  status: "triggered",
  resolvedPly: null,
  trigger: null,
  deferred: false,
  revealed: false,
  chanceMove: null,
});

/** The arrows at `step` when `played` is the move about to be played from `fen`. */
const arrows = (lessons: ReplayLesson[], step = AT, fen = FEN, played = PLAYED) =>
  replayArrows(lessons, step, lineMoves(fen, [played])[0]);

const at = (...lessons: Lesson[]): ReplayLesson[] =>
  lessons.map((l) => ({ lesson: l, at: AT, punished: null }));

describe("the arrows on a replay's board", () => {
  it("are the move played and the lesson's better move, just before the mistake", () => {
    expect(arrows(at(lesson("b1c3")))).toEqual([YOURS, better("b1", "c3")]);
  });

  it("are none at a step no lesson's mistake is played from", () => {
    expect(arrows(at(lesson("b1c3")), AT + 1)).toEqual([]);
    expect(arrows([])).toEqual([]);
  });

  it("are only the move played when it was the best move", () => {
    expect(arrows(at(lesson(PLAYED)))).toEqual([YOURS]);
  });

  it("are only the move played for a rule that ignores the engine", () => {
    expect(arrows(at(ruleLesson("ignored", "b1c3")))).toEqual([YOURS]);
  });

  it("show one better move for two lessons on one move: the first that has one", () => {
    expect(arrows(at(lesson("b1c3"), ruleLesson("required", "d2d4")))).toEqual([YOURS, better("b1", "c3")]);
    expect(arrows(at(ruleLesson("ignored", "d2d4"), lesson("b1c3")))).toEqual([YOURS, better("b1", "c3")]);
  });

  it("are never two on the same squares: a better promotion is not drawn over the one played", () => {
    const promoting = "8/P6k/8/8/8/8/7K/8 w - - 0 60";
    expect(arrows(at(lesson("a7a8q", promoting, "a7a8n")), AT, promoting, "a7a8n")).toEqual([
      { from: "a7", to: "a8", kind: "yours" },
    ]);
  });

  it("are none after the last move, with no move to draw", () => {
    expect(replayArrows(at(lesson("b1c3")), AT, undefined)).toEqual([]);
  });

  it("leave out a saved better move that can't be played", () => {
    for (const odd of ["b1b5", "", "0000"]) expect(arrows(at(lesson(odd)))).toEqual([YOURS]);
  });
});

describe("the caption of a replay's arrows", () => {
  const caption = (lessons: ReplayLesson[], step = AT, fen = FEN, played = PLAYED) =>
    replayArrowsCaption(lessons, step, lineMoves(fen, [played])[0]);

  it("names the move each arrow draws", () => {
    expect(caption(at(lesson("b1c3")))).toBe("Red: Ng5, yours. Green: Nc3, better.");
  });

  it("names only the move played when only that is drawn", () => {
    expect(caption(at(lesson(PLAYED)))).toBe("Red: Ng5, yours.");
  });

  it("says which piece moves, and a capture, promotion or check, as the move's notation does", () => {
    const fen = "3r3k/2P5/8/8/8/1N3N2/8/7K w - - 0 40";
    expect(caption(at(lesson("c7d8q", fen, "b3d4")), AT, fen, "b3d4")).toBe(
      "Red: Nbd4, yours. Green: cxd8=Q+, better.",
    );
  });

  it("is none when there are no arrows", () => {
    expect(caption(at(lesson("b1c3")), AT + 1)).toBeNull();
  });
});
