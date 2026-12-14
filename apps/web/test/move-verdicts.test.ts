import {
  Game,
  STANDARD_START,
  shownLoss,
  verdictRows,
  winChance,
  type Lesson,
  type MoveVerdict,
} from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as BoardModule from "../src/components/Board.tsx";
import type { Board } from "../src/components/Board.tsx";
import { MoveVerdicts, verdictKey } from "../src/components/MoveVerdicts.tsx";
import { shownLesson } from "./lesson-fixture.ts";

type BoardProps = Parameters<typeof Board>[0];

const boards = vi.hoisted(() => [] as BoardProps[]);
vi.mock("../src/components/Board.tsx", async (importOriginal) => ({
  ...(await importOriginal<typeof BoardModule>()),
  Board: (props: BoardProps) => {
    boards.push(props);
    return null;
  },
}));

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 Bb6 6. Qb3
const game = new Game(STANDARD_START);
const MOVES = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "c2c3", "g8f6", "d2d4", "c5b6", "d1b3"].map(
  (uci) => game.push(uci),
);

/**
 * 4. c3, where 4. d3 was better: 51.84% against 37.39%, 14.45 points exactly, but said as 52%
 * and 37%, so 15 points.
 */
const costly: MoveVerdict = {
  kind: "costly",
  index: 6,
  cost: winChance(20) - winChance(-140),
  shown: shownLoss(winChance(20), winChance(-140)),
  best: { move: "d2d3", line: ["d2d3", "g8f6", "e1g1"], score: 20 },
  score: -140,
};

/** 6. Qb3, taught by a lesson. */
const lessonAt = (winBefore: number, winAfter: number): Lesson => ({
  ...shownLesson(MOVES[10]?.before ?? STANDARD_START, "d1b3", "e1g1"),
  winBefore,
  winAfter,
  ply: 10,
});

const verdicts: MoveVerdict[] = [
  { kind: "best", index: 0 },
  { kind: "best", index: 2 },
  { kind: "silent", index: 4, cost: 4 },
  costly,
  { kind: "notJudged", index: 8 },
  { kind: "best", index: 10 },
];

/** The text of some markup, as the page shows it, or as a screen reader reads it. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const shown = (html: string) => text(html.replace(/<span class="sr-only[^"]*">[^<]*<\/span>/g, ""));
const heard = (html: string) => text(html.replace(/<span aria-hidden="true"[^>]*>.*?<\/span><\/span>/g, ""));

function render({
  lesson = null,
  open = null,
  source = "played",
}: {
  lesson?: Lesson | null;
  open?: string | null;
  source?: "played" | "pgn";
}) {
  boards.length = 0;
  return renderToStaticMarkup(
    createElement(MoveVerdicts, {
      rows: verdictRows(verdicts, new Set(lesson ? [10] : [])),
      line: 0,
      moves: MOVES,
      userColour: "w",
      source,
      lessons: new Map(lesson ? [[10, lesson]] : []),
      open,
      onOpen: () => {},
      onShowLesson: () => {},
    }),
  );
}

/** Each row of the list, as the page shows it. */
const rows = (html: string) => [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, row = ""]) => shown(row));

describe("the list of the player's moves", () => {
  it("lists runs of best moves, costly moves and moves not judged, with no row for a silent move", () => {
    const html = render({});
    expect(rows(html)).toEqual([
      "Moves 1 to 2: best",
      "4. c3 · 15 points lost · d3 was better",
      "Move 5: not judged",
      "Move 6: best",
    ]);
    expect(text(html)).toContain(
      "A costly move lost 10 or more points of your winning chances, as the engine sees it.",
    );
  });

  it("makes only a costly move a button, named in words", () => {
    const html = render({});
    const buttons = [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, b = ""]) => heard(b));
    expect(buttons).toEqual([
      "Move 4, pawn to c3: 15 points of winning chances lost. Pawn to d3 was better.",
    ]);
  });

  it("marks a costly move with the bar, and a lesson's move with the lesson's mark instead", () => {
    const html = render({ lesson: lessonAt(62, 44) });
    expect([...html.matchAll(/data-mark="([^"]*)"/g)].map(([, mark]) => mark)).toEqual(["costly", "mistake"]);
  });

  it("gives a lesson's move its lesson's row, with the lesson's own figure", () => {
    const html = render({ lesson: lessonAt(62, 44) });
    expect(rows(html).at(-1)).toEqual("6. ♕b3 · 18 points lost · See its lesson");
    const buttons = [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, b = ""]) => heard(b));
    expect(buttons.at(-1)).toEqual("Move 6, queen to b3: 18 points of winning chances lost. See its lesson.");
  });

  it("counts a lesson's figure between the whole percentages its text gives", () => {
    // 51.8% and 37.4%, said as 52% and 37%: 15 points, where the exact loss is 14.4.
    const html = render({ lesson: lessonAt(51.8, 37.4) });
    expect(rows(html).at(-1)).toEqual("6. ♕b3 · 15 points lost · See its lesson");
  });

  it("gives a lesson's row no figure under the threshold, never '1 points'", () => {
    const html = render({ lesson: lessonAt(99.5, 98.5) });
    expect(rows(html).at(-1)).toEqual("6. ♕b3 · See its lesson");
    expect(text(html)).not.toMatch(/\b1 points/);
  });
});

describe("a costly move's comparison", () => {
  it("sets what happened beside the engine's line, labelled, ending on a difference that adds up", () => {
    const html = render({ open: String(verdictKey(0, 6)) });
    expect(text(html)).toContain(
      "Your line is what happened in your game. The engine's line is how d3 could have gone, as the engine predicts.",
    );
    expect(boards.map((b) => b.label)).toEqual(["Your line", "The engine's line"]);
    expect(boards.every((b) => b.fen === MOVES[6]?.before)).toBe(true);
    expect(text(html)).toContain(
      "With d3, the engine gave you 52% winning chances. After c3, 37%. 15 points lost.",
    );
  });

  it("says in an imported game that the engine predicts both sides' moves", () => {
    const html = render({ open: String(verdictKey(0, 6)), source: "pgn" });
    expect(text(html)).toContain("as the engine predicts the moves of both sides.");
    expect(text(html)).not.toContain("your opponent");
  });

  it("is built only while it is open", () => {
    render({});
    expect(boards).toEqual([]);
  });
});
