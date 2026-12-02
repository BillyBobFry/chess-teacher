import type { FiredRule } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { afterAttempt, missWording, type Attempt } from "../src/lib/practice.ts";

const found = (move: string): Attempt => ({ move, verdict: { pass: true }, reply: null, fired: null });
const missed = (move: string): Attempt => ({
  move,
  verdict: { pass: false, why: "worse" },
  reply: null,
  fired: null,
});

describe("a practice position", () => {
  it("is found at the first try", () => {
    expect(afterAttempt([], found("g1f3"))).toEqual({
      kind: "reveal",
      attempts: [found("g1f3")],
      result: "first_try",
    });
  });

  it("can be tried once more after a miss", () => {
    expect(afterAttempt([], missed("a2a3"))).toEqual({ kind: "answer", misses: [missed("a2a3")] });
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
