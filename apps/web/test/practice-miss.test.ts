import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Miss } from "../src/components/PracticeAnswer.tsx";
import type { Attempt } from "../src/lib/practice.ts";
import { shownLesson } from "./lesson-fixture.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const LESSON = shownLesson(START, "e2e4", "g1f3");
const ENGINE = "What the engine thinks";

const miss = (move: string, why: "worse" | "rule" | "same_move"): Attempt => ({
  move,
  verdict: { pass: false, why },
  reply: null,
  fired: null,
  scores: { best: 50, move: -300, original: -200 },
});

/** The miss as the player reads it, moves in letters. */
const text = (attempt: Attempt) =>
  renderToStaticMarkup(createElement(Miss, { lesson: LESSON, attempt }))
    .replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .replaceAll("&#x27;", "'");

describe("a miss before the answer", () => {
  it("says only why, with nothing to rate, when it is the game move", () => {
    const said = text(miss("e2e4", "same_move"));
    expect(said).toContain("That is the move you played in the game.");
    expect(said).not.toContain(ENGINE);
  });

  it("puts the rule's why above the engine's ratings, not under the engine's name", () => {
    const said = text(miss("a2a3", "rule"));
    expect(said.indexOf("doesn't help")).toBeGreaterThanOrEqual(0);
    expect(said.indexOf("doesn't help")).toBeLessThan(said.indexOf(ENGINE));
  });

  it("puts the engine's why under the engine's name", () => {
    const said = text(miss("a2a3", "worse"));
    expect(said.indexOf(ENGINE)).toBeGreaterThanOrEqual(0);
    expect(said.indexOf(ENGINE)).toBeLessThan(said.indexOf("doesn't help"));
  });
});
