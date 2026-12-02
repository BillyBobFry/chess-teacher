import { describe, expect, it } from "vitest";
import { afterAttempt, type Attempt } from "../src/lib/practice.ts";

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
