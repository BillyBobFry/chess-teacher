import { DEFAULT_CONFIG, Game, detectMistake, type Lesson } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LessonRow } from "../src/components/LessonRow.tsx";
import { FullStrengthNote } from "../src/components/ReplayBoard.tsx";

/** 2. Ng5, a consequence lesson. */
function mistake(): Lesson {
  const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2";
  const lesson = detectMistake(
    1,
    0,
    fen,
    "f3g5",
    new Game(fen, ["f3g5"]),
    [{ move: "b1c3", score: 30, pv: ["b1c3", "b8c6", "f1c4", "g8f6"] }],
    [{ move: "d8g5", score: 300, pv: ["d8g5", "d2d4", "g5g6"] }],
    DEFAULT_CONFIG,
  );
  if (!lesson) throw new Error("expected a lesson");
  return { ...lesson, status: "expired", resolvedPly: 10 };
}

/** The text of some markup, as the page shows it and a screen reader reads it. */
const text = (html: string) =>
  html
    // Inline: part of the text around it.
    .replace(/<\/?span[^>]*>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const row = (fullStrength: { count: number; first: number; last: number } | null) =>
  text(
    renderToStaticMarkup(
      createElement(LessonRow, {
        id: 1,
        lesson: mistake(),
        played: [],
        gameId: "g",
        open: false,
        note: null,
        fullStrength,
      }),
    ),
  );

describe("LessonRow", () => {
  it("says when the opponent played at full strength to punish it, by move number", () => {
    expect(row({ count: 3, first: 3, last: 5 })).toContain(
      "Your opponent played 3 moves at full strength, from move 3 to 5",
    );
    expect(row({ count: 1, first: 4, last: 4 })).toContain("Your opponent played move 4 at full strength");
    expect(row(null)).not.toContain("full strength");
  });
});

describe("FullStrengthNote", () => {
  const note = (lesson: Lesson | null, onShowLesson: (() => void) | null) =>
    renderToStaticMarkup(createElement(FullStrengthNote, { lesson, onShowLesson }));

  it("names the mistake the opponent's move was punishing, with a way to its lesson", () => {
    const html = note(mistake(), () => {});
    expect(text(html)).toBe("Your opponent played this at full strength, to punish 2. Ng5. Show lesson");
    expect(html).toMatch(/<button[^>]*>Show lesson<\/button>/);
  });

  it("says less when the save can't tell which mistake it was, and offers no lesson", () => {
    expect(text(note(null, null))).toBe(
      "Your opponent played this at full strength, to punish an earlier mistake.",
    );
    expect(text(note(mistake(), null))).not.toContain("Show lesson");
  });
});
