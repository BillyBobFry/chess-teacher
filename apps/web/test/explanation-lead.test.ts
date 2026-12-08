import { DEFAULT_CONFIG, Game, detectMistake, type Lesson } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Explanation } from "../src/components/Explanation.tsx";

/** 2. Ng5, a costly consequence lesson whose best move is 2. Nc3. */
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

/** The explanation's opening sentence, as a screen reader reads it: moves in letters. */
const lead = (props: { better?: string | null }) => {
  const html = renderToStaticMarkup(
    createElement(Explanation, { lesson: mistake(), coachConcept: null, ...props }),
  );
  const first = /<p class="lead">(.*?)<\/p>/.exec(html)?.[1] ?? "";
  return first.replace(/<span aria-hidden="true">[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "");
};

describe("the explanation's opening sentence", () => {
  it("names the lesson's best move as better, in a game's review", () => {
    expect(lead({})).toMatch(/^On move 2 you played Ng5\b.*\. Nc3\b.* was better\.$/);
  });

  it("names the better move the practice answer presents", () => {
    expect(lead({ better: "b1c3" })).toMatch(/^On move 2 you played Ng5\b.*\. Nc3\b.* was better\.$/);
  });

  it("names no better move when the practice answer presents none", () => {
    expect(lead({ better: null })).toMatch(/^On move 2 you played Ng5\b[^.]*\.$/);
  });
});
