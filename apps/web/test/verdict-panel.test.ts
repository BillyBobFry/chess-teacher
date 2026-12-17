import {
  Game,
  STANDARD_START,
  shownLoss,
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
import { VerdictPanel } from "../src/components/VerdictPanel.tsx";
import type { AnalysisTasks } from "../src/lib/analysis-tasks.ts";
import { shownVerdicts, verdictMarks, verdictTaskKey } from "../src/lib/verdict-marks.ts";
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

/** 3. Bc4, where the engine's choice was 3. Bb5, its line 3. Bb5 a6 4. Ba4. */
const silent: MoveVerdict = {
  kind: "silent",
  index: 4,
  cost: 4,
  best: { move: "f1b5", line: ["f1b5", "a7a6", "b5a4"], score: 30 },
};

/** 6. Qb3, where the engine's choice was 6. O-O, its line 6. O-O O-O. */
const castles = { move: "e1g1", line: ["e1g1", "e8g8"], score: 40 };

/** A saved line that is not a legal move anywhere in this game. */
const unplayable = { move: "a1a8", line: ["a1a8", "e8g8"], score: 40 };

const verdicts: MoveVerdict[] = [
  { kind: "best", index: 0 },
  { kind: "best", index: 2 },
  silent,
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
/** The page as shown: the layers of a held slot that are hidden left out too (`invisible`). */
const visible = (html: string) =>
  shown(html.replace(/<div class="[^"]*\binvisible\b[^"]*"[^>]*>.*?<\/div>/g, ""));
const buttonsOf = (html: string) => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)];
/** The panel's first line, its sentence, as the page shows it and as a screen reader hears it. */
const sentence = (html: string) => {
  const line = html.match(/<p data-sentence[^>]*>(.*?)<\/p>/)?.[1] ?? "";
  return { shown: shown(line), heard: heard(line) };
};

function render({
  selected,
  lesson = null,
  source = "played",
  listed = verdicts,
  checks = new Map(),
  extensions = new Map(),
}: {
  selected: number | null;
  lesson?: Lesson | null;
  source?: "played" | "pgn";
  listed?: (MoveVerdict | MoveCandidate)[];
  checks?: AnalysisTasks<MoveVerdict>;
  extensions?: AnalysisTasks<string[]>;
}) {
  boards.length = 0;
  return renderToStaticMarkup(
    createElement(VerdictPanel, {
      line: 0,
      moves: MOVES,
      selected,
      verdicts: new Map(listed.map((v) => [v.index, v])),
      lessons: new Map(lesson ? [[10, lesson]] : []),
      userColour: "w",
      source,
      searches: {
        checks,
        onCheck: () => {},
        onStopCheck: () => {},
        extensions,
        onExtend: () => {},
        onStopExtend: () => {},
      },
      onShowLesson: () => {},
    }),
  );
}

describe("the panel under the move table", () => {
  it("says what a costly move cost and what was better, in words too", () => {
    const html = render({ selected: 6 });
    expect(sentence(html)).toEqual({
      shown: "4. c3 · 15 points lost · d3 was better",
      heard: "Move 4, pawn to c3: 15 points of winning chances lost. Pawn to d3 was better.",
    });
    expect(html).toContain('data-mark="costly"');
  });

  it("says a best move was the engine's own choice, with no figure and nothing to open", () => {
    const html = render({ selected: 2 });
    expect(sentence(html)).toEqual({
      shown: "2. ♘f3 · best: the engine's own choice",
      heard: "Move 2, knight to f3: best, the engine's own choice.",
    });
    expect(html).toContain('data-mark="best"');
    expect(buttonsOf(html)).toEqual([]);
    expect(boards).toEqual([]);
  });

  it("names a silent move's engine's choice, with no figure and no verdict, in words too", () => {
    const html = render({ selected: 4 });
    expect(sentence(html)).toEqual({
      shown: "3. ♗c4 · ♗b5 was the engine's choice",
      heard: "Move 3, bishop to c4. Bishop to b5 was the engine's choice.",
    });
    expect(html).not.toContain("data-mark");
    expect(text(html)).not.toMatch(/points|better|best|costly/);
  });

  it("steps through a silent move's engine's line from a button with a full target", () => {
    const html = render({ selected: 4 });
    const [button, ...others] = buttonsOf(html);
    expect(others).toEqual([]);
    expect(shown(button?.[2] ?? "")).toEqual("The engine's line: 3. ♗b5 a6 4. ♗a4");
    expect(heard(button?.[2] ?? "")).toContain(
      "(White's move 3: bishop to b5) (Black's move 3: pawn to a6) (White's move 4: bishop to a4)",
    );
  });

  it("shows nothing for a move not judged, the opponent's move or the start", () => {
    expect(render({ selected: 8 })).toBe("");
    expect(render({ selected: 7 })).toBe("");
    expect(render({ selected: null })).toBe("");
  });

  it("shows nothing for a silent or costly move whose saved line will not play from it", () => {
    // The client sends the best lines it saves, so the server can't vouch for them (D4).
    for (const best of [unplayable, { move: "e1c1", line: ["e1c1"], score: 30 }]) {
      expect(render({ selected: 4, listed: [{ ...silent, best }] })).toBe("");
      expect(render({ selected: 6, listed: [{ ...costly, best }] })).toBe("");
    }
  });

  it("offers a lesson's move's lesson, then the engine's choice and its line, with no figure", () => {
    for (const verdict of [
      { kind: "silent" as const, index: 10, cost: 6, best: castles },
      { ...costly, index: 10, best: castles },
    ]) {
      const html = render({
        selected: 10,
        lesson: lessonAt(62, 44),
        listed: [...verdicts.slice(0, 5), verdict],
      });
      expect(buttonsOf(html).map(([, , b = ""]) => shown(b))).toEqual([
        "See its lesson",
        "The engine's line: 6. O-O O-O",
      ]);
      expect(sentence(html)).toEqual({
        shown: "6. ♕b3 · O-O was the engine's choice",
        heard: "Move 6, queen to b3. Castles kingside was the engine's choice.",
      });
      expect(text(html)).not.toMatch(/points|better/);
      expect(html).not.toContain("data-mark");
    }
  });

  it("offers only the lesson for a lesson's move whose saved line will not play from it", () => {
    for (const verdict of [
      { kind: "silent" as const, index: 10, cost: 6, best: unplayable },
      { ...costly, index: 10, best: unplayable },
    ]) {
      const html = render({ selected: 10, lesson: lessonAt(62, 44), listed: [verdict] });
      expect(shown(html)).toEqual("See its lesson");
    }
  });

  it("offers only the lesson for a lesson's move that was the engine's own choice", () => {
    const html = render({ selected: 10, lesson: lessonAt(62, 44) });
    expect(shown(html)).toEqual("See its lesson");
    expect(boards).toEqual([]);
  });
});

describe("a costly move's comparison", () => {
  it("sets what happened beside the engine's line, labelled, ending on a difference that adds up", () => {
    const html = render({ selected: 6 });
    expect(text(html)).toContain(
      "Your line is what happened in your game. The engine's line is how d3 could have gone, as the engine predicts.",
    );
    expect(boards.map((b) => b.label)).toEqual(["Your line", "The engine's line"]);
    expect(boards.every((b) => b.fen === MOVES[6]?.before)).toBe(true);
    expect(text(html)).toContain(
      "With d3, the engine gave you 52% winning chances. After c3, 37%. 15 points lost.",
    );
  });

  it("keeps the difference's line from the start, hidden until both lines are at their end", () => {
    const html = render({ selected: 6 });
    expect(html).toMatch(/<p class="m-0 invisible">[^]*?15 points lost\.[^]*?<\/p>/);
  });

  it("says in an imported game that the engine predicts both sides' moves", () => {
    const html = render({ selected: 6, source: "pgn" });
    expect(text(html)).toContain("as the engine predicts the moves of both sides.");
    expect(text(html)).not.toContain("your opponent");
  });
});

describe("a game saved before best lines", () => {
  // 4. c3 and 5. d4: the candidates, as their scores alone show them.
  const candidates: MoveCandidate[] = [
    { kind: "candidate", index: 6 },
    { kind: "candidate", index: 8 },
  ];
  const key = verdictTaskKey(0, 6);
  const checked = (verdict: MoveVerdict) => new Map([[key, { status: "done" as const, result: verdict }]]);

  it("says a candidate may be costly, with no figure and no better move, says why, and offers a check", () => {
    const html = render({ selected: 6, listed: candidates });
    expect(sentence(html)).toEqual({
      shown: "4. c3 · may be costly",
      heard: "Move 4, pawn to c3: may be costly.",
    });
    expect(html).toContain('data-mark="candidate"');
    expect(text(html)).toContain(
      "This game was saved before the review kept the engine's better moves. The engine checks a move when you ask.",
    );
    expect(buttonsOf(html).map(([, , b = ""]) => shown(b))).toEqual(["Check it"]);
    expect(boards).toEqual([]);
  });

  it("waits while a candidate is checked, its button's name unchanged, with Stop beside it", () => {
    const html = render({
      selected: 6,
      listed: candidates,
      checks: new Map([[key, { status: "running", run: 1, progress: 0 }]]),
    });
    const [check, stop] = buttonsOf(html);
    expect(heard(check?.[2] ?? "")).toEqual("Check it");
    expect(check?.[1]).toContain('data-pending="true"');
    expect(shown(stop?.[2] ?? "")).toEqual("Stop checking");
  });

  it("says when a check failed, and the candidate can be checked again", () => {
    const html = render({ selected: 6, listed: candidates, checks: new Map([[key, { status: "failed" }]]) });
    expect(text(html)).toContain("The engine stopped before it finished checking move 4. Check it again.");
    expect(html).toContain('role="alert"');
    expect(buttonsOf(html)[0]?.[1]).not.toContain("data-pending");
  });

  it("turns a candidate found costly into a costly move, its comparison shown", () => {
    const html = render({ selected: 6, listed: candidates, checks: checked(costly) });
    expect(sentence(html).shown).toEqual("4. c3 · 15 points lost · d3 was better");
    expect(boards.map((b) => b.label)).toEqual(["Your line", "The engine's line"]);
  });

  it("says a candidate found not costly was checked, and names the engine's choice the check found", () => {
    const html = render({
      selected: 6,
      listed: candidates,
      checks: checked({ kind: "silent", index: 6, cost: 4, best: costly.best }),
    });
    expect(sentence(html)).toEqual({
      shown: "4. c3 · checked: not costly · d3 was the engine's choice",
      heard: "Move 4, pawn to c3: checked, not costly. Pawn to d3 was the engine's choice.",
    });
    expect(buttonsOf(html).map(([, , b = ""]) => shown(b))).toEqual(["The engine's line: 4. d3 ♘f6 5. O-O"]);
    expect(html).not.toContain("data-mark");
  });

  it("still says a candidate found not costly was checked when the line found will not play", () => {
    const html = render({
      selected: 6,
      listed: candidates,
      checks: checked({ kind: "silent", index: 6, cost: 4, best: unplayable }),
    });
    // The sentence is where focus goes when the check ends (UX-22).
    expect(sentence(html)).toEqual({
      shown: "4. c3 · checked: not costly",
      heard: "Move 4, pawn to c3: checked, not costly.",
    });
    expect(buttonsOf(html)).toEqual([]);
  });

  it("calls a checked candidate best only when it was the search's own move", () => {
    const html = render({ selected: 6, listed: candidates, checks: checked({ kind: "best", index: 6 }) });
    expect(sentence(html).shown).toEqual("4. c3 · checked: best");
    expect(buttonsOf(html)).toEqual([]);
  });

  it("keeps each check to its own move", () => {
    const html = render({ selected: 8, listed: candidates, checks: checked(costly) });
    expect(sentence(html).shown).toEqual("5. d4 · may be costly");
  });

  it("offers a lesson's move's lesson, not a candidate's check", () => {
    const html = render({
      selected: 10,
      listed: [...candidates, { kind: "candidate", index: 10 }],
      lesson: lessonAt(62, 44),
    });
    expect(shown(html)).toEqual("See its lesson");
  });
});

describe("the verdict marks in the move table", () => {
  const candidate: MoveCandidate = { kind: "candidate", index: 6 };
  const marks = (
    listed: (MoveVerdict | MoveCandidate)[],
    checks: AnalysisTasks<MoveVerdict>,
    lessons: number[],
  ) => [...verdictMarks(shownVerdicts(listed, checks, 0), new Set(lessons))];

  it("marks best and costly moves, and none silent or not judged", () => {
    expect(marks(verdicts, new Map(), [])).toEqual([
      [0, "best"],
      [2, "best"],
      [6, "costly"],
      [10, "best"],
    ]);
  });

  it("leaves a lesson's move to its lesson's mark", () => {
    expect(marks(verdicts, new Map(), [6, 10])).toEqual([
      [0, "best"],
      [2, "best"],
    ]);
  });

  it("marks a candidate until it is checked, then as the check found it", () => {
    const done = (result: MoveVerdict) =>
      new Map([[verdictTaskKey(0, 6), { status: "done" as const, result }]]);
    expect(marks([candidate], new Map(), [])).toEqual([[6, "candidate"]]);
    expect(marks([candidate], new Map([[verdictTaskKey(0, 6), { status: "failed" as const }]]), [])).toEqual([
      [6, "candidate"],
    ]);
    expect(marks([candidate], done(costly), [])).toEqual([[6, "costly"]]);
    expect(marks([candidate], done({ kind: "best", index: 6 }), [])).toEqual([[6, "best"]]);
    expect(marks([candidate], done({ kind: "silent", index: 6, cost: 2, best: costly.best }), [])).toEqual(
      [],
    );
    // A check on another line is another move's.
    expect(
      marks([candidate], new Map([[verdictTaskKey(1, 6), { status: "done" as const, result: costly }]]), []),
    ).toEqual([[6, "candidate"]]);
  });
});

describe("extending a costly move's lines", () => {
  const key = verdictTaskKey(0, 6);
  // After 4. d3 Nf6 5. O-O, the engine's line goes on 5...O-O 6. Bg5.
  const longer = ["d2d3", "g8f6", "e1g1", "e8g8", "c1g5"];
  /** The moves each board's line lists, by board. */
  const lines = (html: string) =>
    [...html.matchAll(/<ol class="line">(.*?)<\/ol>/g)].map(([, line = ""]) => shown(line).split(" "));

  it("is offered when the stored line ends before the difference shows on the board", () => {
    const html = render({ selected: 6 });
    expect(visible(html)).toContain(
      "The lines end before the difference shows in the pieces on the board. Extend the lines",
    );
  });

  it("shows its progress and Stop while the engine searches", () => {
    const html = render({
      selected: 6,
      extensions: new Map([[key, { status: "running", run: 1, progress: 4 }]]),
    });
    expect(visible(html)).toContain("Extending the lines: move 4 of 10 Stop extending");
    expect(html).toMatch(/<progress value="4" max="10" aria-label="Extending the lines: move 4 of 10"/);
    expect(visible(html)).not.toContain("Extend the lines");
  });

  it("steps both lines further and restates the same difference at their end", () => {
    const html = render({ selected: 6, extensions: new Map([[key, { status: "done", result: longer }]]) });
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
    const html = render({ selected: 6, extensions: new Map([[key, { status: "failed" }]]) });
    expect(visible(html)).toContain(
      "The engine stopped before it finished extending the lines. Try again. The lines end before the difference shows in the pieces on the board. Extend the lines",
    );
  });
});
