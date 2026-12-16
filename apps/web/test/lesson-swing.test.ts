import type { RevealState } from "@chess-teacher/contract";
import { Game, STANDARD_START, newSession, type Lesson, type RuleLesson } from "@chess-teacher/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as BoardModule from "../src/components/Board.tsx";
import { LessonSwing } from "../src/components/LessonSwing.tsx";
import { Reveal } from "../src/components/Reveal.tsx";
import { shownLesson } from "./lesson-fixture.ts";

vi.mock("../src/components/Board.tsx", async (importOriginal) => ({
  ...(await importOriginal<typeof BoardModule>()),
  Board: () => null,
}));

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 Bb6, then 6. Qb3 where 6. O-O was better, and 6... O-O.
const OPENING = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "c2c3", "g8f6", "d2d4", "c5b6"];
const FEN_BEFORE = new Game(STANDARD_START, OPENING).fen;

const lessonAt = (winBefore: number, winAfter: number): Lesson => ({
  ...shownLesson(FEN_BEFORE, "d1b3", "e1g1"),
  winBefore,
  winAfter,
  ply: 10,
});

const ruleLesson: RuleLesson = {
  ...shownLesson(FEN_BEFORE, "d1b3", "e1g1"),
  source: "rule",
  rule: "basics/castling_delayed",
  packVersion: 1,
  squares: [],
  facts: {},
  text: { "en-GB": { title: "Castle early", text: "Castling tucks the king away." } },
  engine: "required",
};

/**
 * The text of some markup, as the page shows it (`skip` "sr-only": no screen reader's words) or
 * as a screen reader reads it (`skip` "aria-hidden": no hidden text), elements nested anywhere.
 */
function text(html: string, skip: "sr-only" | "aria-hidden") {
  const skipped = skip === "sr-only" ? /class="[^"]*\bsr-only\b/ : /aria-hidden="true"/;
  const open: boolean[] = [];
  let out = "";
  for (const [, close, attrs, words] of html.matchAll(/<(\/?)\w+([^>]*)>|([^<]+)/g)) {
    if (words !== undefined) {
      if (!open.includes(true)) out += words;
      continue;
    }
    // Each element apart, as the grid's cells are.
    out += " ";
    if (close) open.pop();
    else open.push(skipped.test(attrs ?? ""));
  }
  return out
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .replace(/ ([:.])/g, "$1")
    .trim();
}
/** The block's own text, its group's label left out. */
const body = (html: string) => html.replace(/<h3[^>]*>.*?<\/h3>/, "");

const swing = (lesson: Lesson) => renderToStaticMarkup(createElement(LessonSwing, { lesson }));

function reveal(lesson: Lesson, step: RevealState["step"]) {
  const state = {
    ...newSession({ userColour: "w" }),
    moves: [...OPENING, "d1b3", "e8g8"],
    lessons: [lesson],
  };
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Reveal, {
        gameId: "game",
        state,
        lesson,
        reveal: { lessonId: lesson.id, step, attempts: 0, wrong: [] },
        hint: null,
        explanation: null,
        onGuess: () => {},
        onShowAnswer: () => {},
        onRewind: () => {},
        onContinue: () => {},
      }),
    ),
  );
}

describe("the size of a lesson's swing", () => {
  it("shows the winning chances after the move and with the better move, and the points between", () => {
    const html = swing(lessonAt(62.4, 43.6));
    expect(html).toMatch(/<section aria-labelledby="([^"]+)"[^>]*><h3 id="\1"[^>]*>Winning chances<\/h3>/);
    expect(text(html, "sr-only")).toBe(
      "Winning chances Your move ♕b3 44% Better move O-O 62% 18 points lost",
    );
    expect(text(body(html), "aria-hidden")).toBe(
      "Your move, queen to b3: 44% winning chances. Better move O-O (White's move 6: castles kingside): 62%. 18 points lost",
    );
  });

  it("offers the better move as the one button, named by the move", () => {
    const html = swing(lessonAt(62, 44));
    const buttons = [...html.matchAll(/<button/g)];
    expect(buttons).toHaveLength(1);
    expect(text(html.slice(html.indexOf("<button")), "aria-hidden")).toMatch(
      /^O-O \(White's move 6: castles kingside\): 62%/,
    );
  });

  it("is silent under the threshold", () => {
    expect(swing(lessonAt(59.6, 49.7))).toBe("");
  });

  it("is silent for a pack's rule, which has no diagnosed figures", () => {
    expect(swing(ruleLesson)).toBe("");
  });

  it("shows in the lesson, not while the player looks for the cause", () => {
    const lesson = lessonAt(62, 44);
    expect(reveal(lesson, "explain")).toContain("18 points lost");
    expect(reveal(lesson, "find")).not.toContain("Winning chances");
  });
});
