import type { FiredRule } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import {
  afterAttempt,
  missWording,
  passWording,
  practiceRatings,
  type Attempt,
} from "../src/lib/practice.ts";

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
  it("says the player chose the best move when it is the engine's", () => {
    expect(passWording(found("g1f3"), "g1f3")).toBe("best");
  });

  it("otherwise says it is better than the move played", () => {
    expect(passWording(found("b1c3"), "g1f3")).toBe("better");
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
