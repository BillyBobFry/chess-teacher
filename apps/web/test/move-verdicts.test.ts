import {
  Game,
  STANDARD_START,
  shownLoss,
  verdictRows,
  winChance,
  type Lesson,
  type MoveCandidate,
  type MoveVerdict,
} from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as BoardModule from "../src/components/Board.tsx";
import type { Board } from "../src/components/Board.tsx";
import { MoveVerdicts, verdictKey } from "../src/components/MoveVerdicts.tsx";
import type { AnalysisTasks } from "../src/lib/analysis-tasks.ts";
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
  listed = verdicts,
  checks = new Map(),
  extensions = new Map(),
}: {
  lesson?: Lesson | null;
  open?: string | null;
  source?: "played" | "pgn";
  listed?: (MoveVerdict | MoveCandidate)[];
  checks?: AnalysisTasks<MoveVerdict>;
  extensions?: AnalysisTasks<string[]>;
}) {
  boards.length = 0;
  return renderToStaticMarkup(
    createElement(MoveVerdicts, {
      rows: verdictRows(listed, new Set(lesson ? [10] : [])),
      line: 0,
      moves: MOVES,
      userColour: "w",
      source,
      lessons: new Map(lesson ? [[10, lesson]] : []),
      open,
      onOpen: () => {},
      onShowLesson: () => {},
      searches: {
        checks,
        onCheck: () => {},
        onStopCheck: () => {},
        extensions,
        onExtend: () => {},
        onStopExtend: () => {},
      },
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

/** The page as shown: the layers of a held slot that are hidden left out too (`invisible`). */
const visible = (html: string) =>
  shown(html.replace(/<div class="[^"]*\binvisible\b[^"]*"[^>]*>.*?<\/div>/g, ""));
const buttonsOf = (html: string) => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)];

describe("a game saved before best lines", () => {
  // 4. c3 and 5. d4: the candidates, as their scores alone show them.
  const candidates: MoveCandidate[] = [
    { kind: "candidate", index: 6 },
    { kind: "candidate", index: 8 },
  ];
  const key = String(verdictKey(0, 6));
  const checked = (verdict: MoveVerdict) => new Map([[key, { status: "done" as const, result: verdict }]]);

  it("lists only its candidates, with no figure and no better move, and says why", () => {
    const html = render({ listed: candidates });
    expect(rows(html)).toEqual(["4. c3 · may be costly · Check it", "5. d4 · may be costly · Check it"]);
    expect(text(html)).toContain(
      "This game was saved before the review kept the engine's better moves. The engine checks a move when you press it.",
    );
    expect(buttonsOf(html).map(([, , b = ""]) => heard(b))).toEqual([
      "Move 4, pawn to c3: may be costly. Check it with the engine.",
      "Move 5, pawn to d4: may be costly. Check it with the engine.",
    ]);
  });

  it("waits while a candidate is checked, its name unchanged, with Stop beside it", () => {
    const html = render({
      listed: candidates,
      checks: new Map([[key, { status: "running", run: 1, progress: 0 }]]),
    });
    expect(rows(html)[0]).toEqual("4. c3 · checking… Stop checking");
    const [row, stop] = buttonsOf(html);
    expect(heard(row?.[2] ?? "")).toEqual("Move 4, pawn to c3: may be costly. Check it with the engine.");
    expect(row?.[1]).toContain('data-pending="true"');
    expect(shown(stop?.[2] ?? "")).toEqual("Stop checking");
  });

  it("says when a check failed, and the candidate can be pressed again", () => {
    const html = render({ listed: candidates, checks: new Map([[key, { status: "failed" }]]) });
    expect(rows(html)[0]).toEqual(
      "4. c3 · may be costly · Check it The engine stopped before it finished checking move 4. Check it again.",
    );
    expect(html).toContain('role="alert"');
    expect(buttonsOf(html)[0]?.[1]).not.toContain("data-pending");
  });

  it("turns a candidate found costly into a costly move's row", () => {
    const html = render({ listed: candidates, checks: checked(costly) });
    expect(rows(html)).toEqual([
      "4. c3 · 15 points lost · d3 was better",
      "5. d4 · may be costly · Check it",
    ]);
    expect(buttonsOf(html)[0]?.[1]).toContain("aria-expanded");
  });

  it("opens a candidate found costly as a costly move's comparison", () => {
    render({ listed: candidates, checks: checked(costly), open: key });
    expect(boards.map((b) => b.label)).toEqual(["Your line", "The engine's line"]);
  });

  it("says a candidate found not costly was checked, as text", () => {
    const html = render({ listed: candidates, checks: checked({ kind: "silent", index: 6, cost: 4 }) });
    expect(rows(html)[0]).toEqual("4. c3 · checked: not costly");
    expect(heard(html.match(/<li[^>]*>(.*?)<\/li>/)?.[1] ?? "")).toEqual(
      "Move 4, pawn to c3: checked, not costly.",
    );
    expect(buttonsOf(html).length).toBe(1);
  });

  it("calls a checked candidate best only when it was the search's own move", () => {
    const html = render({ listed: candidates, checks: checked({ kind: "best", index: 6 }) });
    expect(rows(html)[0]).toEqual("4. c3 · checked: best");
  });

  it("gives a lesson's move its lesson's row, not a candidate's", () => {
    const html = render({
      listed: [...candidates, { kind: "candidate", index: 10 }],
      lesson: lessonAt(62, 44),
    });
    expect(rows(html).at(-1)).toEqual("6. ♕b3 · 18 points lost · See its lesson");
  });
});

describe("extending a costly move's lines", () => {
  const key = String(verdictKey(0, 6));
  // After 4. d3 Nf6 5. O-O, the engine's line goes on 5...O-O 6. Bg5.
  const longer = ["d2d3", "g8f6", "e1g1", "e8g8", "c1g5"];
  /** The moves each board's line lists, by board. */
  const lines = (html: string) =>
    [...html.matchAll(/<ol class="line">(.*?)<\/ol>/g)].map(([, line = ""]) => shown(line).split(" "));

  it("is offered when the stored line ends before the difference shows on the board", () => {
    const html = render({ open: key });
    expect(visible(html)).toContain(
      "The lines end before the difference shows in the pieces on the board. Extend the lines",
    );
  });

  it("shows its progress and Stop while the engine searches", () => {
    const html = render({
      open: key,
      extensions: new Map([[key, { status: "running", run: 1, progress: 4 }]]),
    });
    expect(visible(html)).toContain("Extending the lines: move 4 of 10 Stop extending");
    expect(html).toMatch(/<progress value="4" max="10" aria-label="Extending the lines: move 4 of 10"/);
    expect(visible(html)).not.toContain("Extend the lines");
  });

  it("steps both lines further and restates the same difference at their end", () => {
    const html = render({ open: key, extensions: new Map([[key, { status: "done", result: longer }]]) });
    expect(lines(html)).toEqual([
      ["c3", "♘f6", "d4", "♗b6", "♕b3"],
      ["d3", "♘f6", "O-O", "O-O", "♗g5"],
    ]);
    expect(text(html)).toContain(
      "With d3, the engine gave you 52% winning chances. After c3, 37%. 15 points lost.",
    );
    expect(visible(html)).toContain(
      "The engine's line goes 2 moves further. Your line goes as far as the game did.",
    );
  });

  it("says when extending failed, and offers it again", () => {
    const html = render({ open: key, extensions: new Map([[key, { status: "failed" }]]) });
    expect(visible(html)).toContain(
      "The engine stopped before it finished extending the lines. Try again. The lines end before the difference shows in the pieces on the board. Extend the lines",
    );
  });
});
