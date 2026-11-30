/** A rule's lesson in words: its pack's text, as plain text, with the move and facts filled in. */

import { describe, expect, it } from "vitest";
import { Game, STANDARD_START, type RuleLesson } from "@chess-teacher/core";
import { lessonTitle, ruleText } from "../src/index.ts";

/** 2. Qh5 in 1. e4 e5, taught by a rule with `text`. */
function lesson(text: RuleLesson["text"], facts: RuleLesson["facts"] = {}): RuleLesson {
  return {
    source: "rule",
    rule: "test/rules/queen",
    packVersion: 1,
    squares: ["h5"],
    facts,
    text,
    engine: "ignored",
    id: 1,
    line: 0,
    ply: 2,
    userColour: "w",
    fenBefore: new Game(STANDARD_START, ["e2e4", "e7e5"]).fen,
    userMove: "d1h5",
    bestMove: "g1f3",
    bestScore: 30,
    userScore: 10,
    kind: "consequence",
    userLine: ["d1h5"],
    bestLine: ["g1f3"],
    status: "triggered",
    resolvedPly: 3,
    trigger: null,
    deferred: false,
    foundCause: null,
    chanceMove: null,
  };
}

describe("a rule's lesson in words", () => {
  it("fills in the move, a piece by its name and a number as the locale writes it", () => {
    const l = lesson(
      { "en-GB": { title: "Develop first", text: "{move} moves your {piece} on move {n} of {big}." } },
      {
        piece: { type: "piece_type", value: "q" },
        n: { type: "int", value: 2 },
        big: { type: "int", value: 12000 },
      },
    );
    expect(ruleText(l, "en-GB")).toBe("Qh5 moves your queen on move 2 of 12,000.");
    expect(lessonTitle(l, "en-GB")).toBe("Develop first");
  });

  it("is in the player's locale where the pack has it, and in en-GB where it hasn't", () => {
    const text = {
      "en-GB": { title: "Develop your pieces", text: "{move} is early." },
      "en-US": { title: "Develop your pieces first", text: "{move} is too early." },
    };
    expect([lessonTitle(lesson(text), "en-US"), ruleText(lesson(text), "en-US")]).toEqual([
      "Develop your pieces first",
      "Qh5 is too early.",
    ]);
    const gb = { "en-GB": text["en-GB"] };
    expect([lessonTitle(lesson(gb), "en-US"), ruleText(lesson(gb), "en-US")]).toEqual([
      "Develop your pieces",
      "Qh5 is early.",
    ]);
  });

  it("leaves what looks like markup as it is: the pack's words are only ever text", () => {
    const l = lesson({ "en-GB": { title: "<b>Queen</b>", text: "<img src=x onerror=alert(1)> {move}" } });
    expect(ruleText(l, "en-GB")).toBe("<img src=x onerror=alert(1)> Qh5");
    expect(lessonTitle(l, "en-GB")).toBe("<b>Queen</b>");
  });
});
