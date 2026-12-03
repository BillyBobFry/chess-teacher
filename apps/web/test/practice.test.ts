import type { FiredRule } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import {
  afterAttempt,
  missWording,
  passWording,
  practiceRatings,
  type Attempt,
} from "../src/lib/practice.ts";
import { m } from "../src/paraglide/messages.js";

const scores = { move: 0, original: -200 };
const found = (move: string): Attempt => ({
  move,
  verdict: { pass: true },
  reply: null,
  fired: null,
  scores,
});
const missed = (move: string): Attempt => ({
  move,
  verdict: { pass: false, why: "worse" },
  reply: null,
  fired: null,
  scores,
});

describe("a practice position", () => {
  it("is found at the first try", () => {
    expect(afterAttempt([], found("g1f3"))).toEqual({
      kind: "reveal",
      attempts: [found("g1f3")],
      result: "first_try",
    });
  });

  it("keeps a miss on the board until the player asks to try again", () => {
    expect(afterAttempt([], missed("a2a3"))).toEqual({ kind: "retry", misses: [missed("a2a3")] });
  });

  it("is found at the second try", () => {
    expect(afterAttempt([missed("a2a3")], found("g1f3"))).toMatchObject({
      kind: "reveal",
      result: "second_try",
    });
  });

  it("shows the answer after a second miss", () => {
    expect(afterAttempt([missed("a2a3")], missed("h2h3"))).toEqual({
      kind: "reveal",
      attempts: [missed("a2a3"), missed("h2h3")],
      result: "missed",
    });
  });
});

describe("a miss", () => {
  const fired: FiredRule = {
    rule: "chess-teacher/opening/early_queen",
    packVersion: 1,
    squares: [],
    facts: {},
    text: { "en-GB": { title: "Develop before the queen", text: "The queen came out early." } },
    engine: "ignored",
    maxPerGame: null,
    advice: null,
  };
  const brokeTheRule = (move: string): Attempt => ({
    move,
    verdict: { pass: false, why: "rule" },
    reply: null,
    fired,
    scores,
  });

  it("doesn't quote the rule it broke before the answer, as its words name the principle", () => {
    expect(missWording(brokeTheRule("e1e2"), false)).toBe("same_idea");
  });

  it("quotes the rule it broke once the answer is shown", () => {
    expect(missWording(brokeTheRule("e1e2"), true)).toBe("rule_text");
  });

  it("says how it compares with the move played, whether or not the answer is shown", () => {
    expect(missWording(missed("a2a3"), false)).toBe("worse");
    expect(missWording(missed("a2a3"), true)).toBe("worse");
  });
});

describe("a found move", () => {
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  it("says the player chose the best move when it is the engine's", () => {
    expect(passWording(START, found("g1f3"), "g1f3")).toBe("best");
  });

  it("otherwise says it is a good move", () => {
    expect(passWording(START, found("b1c3"), "g1f3")).toBe("better");
  });

  it("is the engine's best move when castling, as the board and the engine both write it", () => {
    expect(passWording("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", found("e1g1"), "e1g1")).toBe("best");
  });

  it("is the engine's best move when promoting, however the promotion is written", () => {
    const fen = "8/4P3/8/8/8/8/k7/4K3 w - - 0 1";
    expect(passWording(fen, found("e7e8q"), "e7e8Q")).toBe("best");
    expect(passWording(fen, found("e7e8q"), "e7e8n")).toBe("better");
  });
});

describe("what an answer is called, and how its ratings compare", () => {
  const graded = (verdict: Attempt["verdict"], s: Attempt["scores"]): Attempt => ({
    ...found("b1c3"),
    verdict,
    scores: s,
  });
  const said = (message: (inputs: { move: string }) => string) => message({ move: "Nc3" });

  it("compare nothing when a found move rates below the move played, rather than contradict either", () => {
    // A rule's lesson passes within a margin below the move played.
    const pass = graded({ pass: true }, { move: -150, original: -100 });
    expect(practiceRatings(pass, "e2e4", true)).toEqual({ move: -150, original: -100, compared: null });
  });

  it("don't say a found move beats the move played when their ratings read the same", () => {
    const pass = graded({ pass: true }, { move: 30, original: 0 });
    expect(practiceRatings(pass, "e2e4", true)).toMatchObject({ compared: "same" });
    expect(said(m.practice_correct_better)).not.toMatch(/better than/);
  });

  it("don't say a move short of the best beats the move played when their ratings read the same", () => {
    const short = graded({ pass: false, why: "short" }, { move: 20, original: 0 });
    expect(practiceRatings(short, "e2e4", true)).toMatchObject({ compared: "same" });
    expect(said(m.practice_miss_short)).not.toMatch(/better than/);
  });

  it("call a move worse than the move played worse", () => {
    const worse = graded({ pass: false, why: "worse" }, { move: -300, original: 0 });
    expect(missWording(worse, true)).toBe("worse");
    expect(practiceRatings(worse, "e2e4", true)).toMatchObject({ compared: "worse" });
  });
});

describe("the engine's ratings of an answer", () => {
  const rated = (move: string, s: Attempt["scores"]): Attempt => ({ ...missed(move), scores: s });

  it("compare it with the move played once the answer is shown", () => {
    expect(practiceRatings(rated("a2a3", { move: 0, original: -200 }), "e2e4", true)).toEqual({
      move: 0,
      original: -200,
      compared: "better",
    });
    expect(practiceRatings(rated("a2a3", { move: -300, original: 0 }), "e2e4", true)).toMatchObject({
      compared: "worse",
    });
  });

  it("call two scores that read the same the same", () => {
    expect(practiceRatings(rated("a2a3", { move: 10, original: 30 }), "e2e4", true)).toMatchObject({
      compared: "same",
    });
  });

  it("before the answer, rate only the player's move, not the move played", () => {
    expect(practiceRatings(rated("a2a3", { move: 0, original: -200 }), "e2e4", false)).toEqual({
      move: 0,
      original: null,
      compared: null,
    });
  });

  it("before the answer, rate nothing when the answer is the move played", () => {
    expect(practiceRatings(rated("e2e4", { move: -200, original: -200 }), "e2e4", false)).toBeNull();
  });
});
