import { CONSEQUENCE, Game, MISSED_CHANCE } from "@chess-teacher/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LineButton, MoveButton } from "../src/components/MoveButton.tsx";
import {
  MoveList,
  MoveMarksLegend,
  markKinds,
  type MarkKinds,
  type MoveListReplay,
} from "../src/components/MoveList.tsx";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
// 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. O-O
const GAME = ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5c6", "d7c6", "e1g1"];
// Black to move, after 1. e4.
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

/** The text of some markup, as the page shows it. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const SPOKEN = /<span class="sr-only[^"]*">([^<]*)<\/span>/g;
/** A move's letters, which a screen reader reads in place of the figurines before them (Notation.tsx). */
const LETTERS = /(<span aria-hidden="true">[^<]*<\/span>)<span class="sr-only[^"]*">[^<]*<\/span>/g;

/** What a screen reader hears after each move's visible text. */
const spoken = (html: string) =>
  [...html.replace(LETTERS, "$1").matchAll(SPOKEN)].map(([, words = ""]) => text(words));

/** Each row of the list as it reads on screen: "1. e4 e5", "2. ♘f3". */
const rows = (html: string) =>
  [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = ""]) =>
    text(row.replace(LETTERS, "$1").replace(SPOKEN, "")),
  );

const list = (startFen: string, moves: string[], replay: MoveListReplay | null) =>
  renderToStaticMarkup(createElement(MoveList, { startFen, moves, orientation: "white", replay }));

const review: MoveListReplay = {
  step: 0,
  onStep: () => {},
  lessons: new Map(),
  punished: new Map(),
  levelled: new Set(),
  notes: new Set(),
  bookExit: null,
  verdicts: new Map(),
};

/** A mark, a shape or an icon, by its `data-mark` and its classes, in either order. */
const MARK =
  /<(?:span|svg)\b(?=[^>]*aria-hidden="true")(?=[^>]*data-mark="([^"]*)")(?=[^>]*class="([^"]*)")/g;

/** Each mark a move's button shows, by its shape and colour, by move. */
const marksOf = (html: string) =>
  [...html.slice(html.indexOf("<ol>")).matchAll(/<button[^>]*><span class="move">(.*?)<\/button>/g)].map(
    ([, marks = ""]) =>
      [...marks.matchAll(MARK)].map(
        ([, mark, cls = ""]) => `${mark} ${cls.includes("chance") ? "chance" : "warning"}`,
      ),
  );

describe("MoveList", () => {
  it("names each move with its number and colour, in play and in the review", () => {
    const expected = [
      "(White's move 1: pawn to e4)",
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
      "(Black's move 2: knight to c6)",
      "(White's move 3: bishop to b5)",
      "(Black's move 3: pawn to a6)",
      "(White's move 4: bishop takes knight on c6)",
      "(Black's move 4: pawn takes bishop on c6)",
      "(White's move 5: castles kingside)",
    ];
    expect(spoken(list(START, GAME, null))).toEqual(expected);
    expect(spoken(list(START, GAME, review))).toEqual(expected);
  });

  it("keeps each move in play a button, not the inline text a sentence uses", () => {
    const html = list(START, GAME.slice(0, 2), null);
    expect(html.match(/<button\b/g)).toHaveLength(2);
    expect(html).not.toContain('role="button"');
  });

  it("pairs the moves by number, with a gap for White when Black moved first", () => {
    expect(rows(list(START, GAME.slice(0, 3), null))).toEqual(["1. e4 e5", "2. ♘f3"]);
    expect(rows(list(AFTER_E4, ["e7e5", "g1f3"], review))).toEqual(["1. … e5", "2. ♘f3"]);
    expect(spoken(list(AFTER_E4, ["e7e5", "g1f3"], review))).toEqual([
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
    ]);
  });
});

describe("MoveList in the review", () => {
  it("says which of the opponent's moves were played at full strength, after the move", () => {
    const html = list(START, GAME.slice(0, 4), { ...review, levelled: new Set([3]) });
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4)",
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
      "(Black's move 2: knight to c6)",
      "(played at full strength)",
    ]);
  });

  it("says which kind of lesson a move's mark marks", () => {
    const lessons = new Map([
      [0, CONSEQUENCE],
      [2, MISSED_CHANCE],
    ] as const);
    const html = list(START, GAME.slice(0, 3), { ...review, lessons });
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4)",
      "(a lesson: a mistake)",
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
      "(a lesson: a missed chance)",
    ]);
  });

  it("says which of the opponent's moves punished a lesson's mistake or took its chance away", () => {
    const punished = new Map([
      [1, CONSEQUENCE],
      [3, MISSED_CHANCE],
    ] as const);
    const html = list(START, GAME.slice(0, 4), { ...review, punished });
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4)",
      "(Black's move 1: pawn to e5)",
      "(punished a mistake)",
      "(White's move 2: knight to f3)",
      "(Black's move 2: knight to c6)",
      "(took away a chance you missed)",
    ]);
  });

  it("marks a lesson's move, the move that punished it and a full-strength move each with its own icon", () => {
    const html = list(START, GAME.slice(0, 4), {
      ...review,
      lessons: new Map([
        [0, CONSEQUENCE],
        [2, MISSED_CHANCE],
      ] as const),
      punished: new Map([[1, CONSEQUENCE]] as const),
      levelled: new Set([1]),
    });
    expect(marksOf(html)).toEqual([
      ["mistake warning"],
      ["punished warning", "full-strength warning"],
      ["mistake chance"],
      [],
    ]);
  });

  it("puts each move's marks inside its button, so pressing a mark steps to the move", () => {
    // 3. Bb5 also left the book: its mark is a button of its own, so it stays outside.
    const html = list(START, GAME.slice(0, 5), {
      ...review,
      lessons: new Map([[0, CONSEQUENCE]] as const),
      punished: new Map([[1, CONSEQUENCE]] as const),
      levelled: new Set([1]),
      notes: new Set([0, 2]),
      verdicts: new Map([[2, "best"]] as const),
      bookExit: { ply: 4, continuations: ["Bc4"], opening: null },
    });
    const moves = html.slice(html.indexOf("<ol>"));
    const marksIn = (part: string) => [...part.matchAll(/data-mark="([^"]*)"/g)].map(([, mark]) => mark);
    // Buttons never nest, so each one ends at the first `</button>` after it.
    const buttons = [...moves.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inside = ""]) => inside);
    const isMove = (inside: string) => inside.includes('class="move"');
    expect(buttons.filter(isMove).map(marksIn)).toEqual([
      ["mistake", "note"],
      ["punished", "full-strength"],
      ["best", "note"],
      [],
      [],
    ]);
    expect(buttons.filter((inside) => !isMove(inside)).map(marksIn)).toEqual([["book-exit"]]);
    expect(marksIn(moves.replace(/<button[^>]*>.*?<\/button>/g, ""))).toEqual([]);
  });

  it("says which move has a coach's note, and marks it with a shape of its own", () => {
    const html = list(START, GAME.slice(0, 3), { ...review, notes: new Set([2]) });
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4)",
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
      "(a coach's note)",
    ]);
    expect(marksOf(html).map((marks) => marks.map((mark) => mark.split(" ")[0]))).toEqual([[], [], ["note"]]);
  });

  it("says which of the player's moves were best, costly or may be costly, each with its own mark", () => {
    const html = list(START, GAME.slice(0, 7), {
      ...review,
      verdicts: new Map([
        [2, "best"],
        [4, "costly"],
        [6, "candidate"],
      ] as const),
    });
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4)",
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
      "(best move)",
      "(Black's move 2: knight to c6)",
      "(White's move 3: bishop to b5)",
      "(a costly move)",
      "(Black's move 3: pawn to a6)",
      "(White's move 4: bishop takes knight on c6)",
      "(may be costly)",
    ]);
    expect(marksOf(html).map((marks) => marks.map((mark) => mark.split(" ")[0]))).toEqual([
      [],
      [],
      ["best"],
      [],
      ["costly"],
      [],
      ["candidate"],
    ]);
  });

  it("marks a lesson's move with its lesson's mark only, whatever its verdict", () => {
    const html = list(START, GAME.slice(0, 5), {
      ...review,
      lessons: new Map([
        [0, CONSEQUENCE],
        [2, MISSED_CHANCE],
        [4, CONSEQUENCE],
      ] as const),
      verdicts: new Map([
        [0, "costly"],
        [2, "best"],
        [4, "candidate"],
      ] as const),
    });
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4)",
      "(a lesson: a mistake)",
      "(Black's move 1: pawn to e5)",
      "(White's move 2: knight to f3)",
      "(a lesson: a missed chance)",
      "(Black's move 2: knight to c6)",
      "(White's move 3: bishop to b5)",
      "(a lesson: a mistake)",
    ]);
    expect(marksOf(html).map((marks) => marks.map((mark) => mark.split(" ")[0]))).toEqual([
      ["mistake"],
      [],
      ["mistake"],
      [],
      ["mistake"],
    ]);
  });

  it("marks the move that left the opening book with a button that says so, and only that move", () => {
    // 3. Bb5 left the book, which has 3. Bc4 and 3. d4 there.
    const html = list(START, GAME, {
      ...review,
      bookExit: { ply: 4, continuations: ["Bc4", "d4"], opening: null },
    });
    const label = 'aria-label="Left the opening book"';
    const rowsWithMark = [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = ""]) => row.includes(label));
    expect(rowsWithMark).toEqual([false, false, true, false, false]);
    const row = html.match(/<li>(.*?)<\/li>/g)?.[2] ?? "";
    // After White's move, before Black's.
    expect(row.indexOf(label)).toBeGreaterThan(row.indexOf("Bb5"));
    expect(row.indexOf(label)).toBeLessThan(row.indexOf("a6"));
    expect(spoken(html)).not.toContain("Left the opening book");
  });

  it("offers to explain the marks only when the list has some", () => {
    const about = "What do the marks mean?";
    const mistake = new Map([[0, CONSEQUENCE]] as const);
    expect(text(list(START, GAME, { ...review, lessons: mistake }))).toContain(about);
    expect(text(list(START, GAME, { ...review, levelled: new Set([3]) }))).toContain(about);
    expect(text(list(START, GAME, { ...review, notes: new Set([2]) }))).toContain(about);
    expect(
      text(list(START, GAME, { ...review, bookExit: { ply: 4, continuations: ["Bc4"], opening: null } })),
    ).toContain(about);
    for (const mark of ["best", "costly", "candidate"] as const)
      expect(text(list(START, GAME, { ...review, verdicts: new Map([[2, mark]]) }))).toContain(about);
    expect(text(list(START, GAME, review))).not.toContain(about);
    expect(text(list(START, GAME, null))).not.toContain(about);
  });
});

describe("markKinds", () => {
  const none = {
    mistake: false,
    punished: false,
    chance: false,
    chanceGone: false,
    fullStrength: false,
    note: false,
    bookExit: false,
    best: false,
    costly: false,
    candidate: false,
  };

  it("finds the kinds of lesson among the game's lessons", () => {
    const mistakes = new Map([
      [0, CONSEQUENCE],
      [4, CONSEQUENCE],
    ] as const);
    expect(markKinds({ ...review, lessons: mistakes })).toEqual({ ...none, mistake: true });
    const chances = new Map([[2, MISSED_CHANCE]] as const);
    expect(markKinds({ ...review, lessons: chances })).toEqual({ ...none, chance: true });
  });

  it("finds the moves that punished a mistake or took a chance away", () => {
    const punished = new Map([[3, CONSEQUENCE]] as const);
    expect(markKinds({ ...review, punished })).toEqual({ ...none, punished: true });
    const gone = new Map([[3, MISSED_CHANCE]] as const);
    expect(markKinds({ ...review, punished: gone })).toEqual({ ...none, chanceGone: true });
  });

  it("finds the moves played at full strength", () => {
    expect(markKinds({ ...review, levelled: new Set([3]) })).toEqual({ ...none, fullStrength: true });
  });

  it("finds the moves with a coach's note", () => {
    expect(markKinds({ ...review, notes: new Set([2]) })).toEqual({ ...none, note: true });
  });

  it("finds the move that left the opening book", () => {
    expect(markKinds({ ...review, bookExit: { ply: 4, continuations: ["Bb5"], opening: null } })).toEqual({
      ...none,
      bookExit: true,
    });
  });

  it("finds the kinds of verdict mark on the player's moves, but for a lesson's move", () => {
    const verdicts = new Map([
      [0, "best"],
      [2, "costly"],
      [4, "best"],
      [6, "candidate"],
    ] as const);
    expect(markKinds({ ...review, verdicts })).toEqual({
      ...none,
      best: true,
      costly: true,
      candidate: true,
    });
    const lessons = new Map([
      [2, CONSEQUENCE],
      [6, CONSEQUENCE],
    ] as const);
    expect(markKinds({ ...review, lessons, verdicts })).toEqual({ ...none, mistake: true, best: true });
  });

  it("finds no marks in a game without lessons", () => {
    expect(markKinds(review)).toEqual(none);
  });
});

describe("MoveMarksLegend", () => {
  const legend = (kinds: MarkKinds) =>
    [...renderToStaticMarkup(createElement(MoveMarksLegend, kinds)).matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(
      ([, item = ""]) => text(item),
    );

  const all = {
    mistake: true,
    punished: true,
    chance: true,
    chanceGone: true,
    fullStrength: true,
    note: true,
    bookExit: true,
    best: true,
    costly: true,
    candidate: true,
  };

  it("says what each mark in the list means, in words", () => {
    expect(legend(all)).toEqual([
      "A lesson: a mistake you made",
      "Your opponent's move that punished it",
      "A lesson: a chance you missed",
      "Your opponent's move that took that chance away",
      "A move your opponent played at full strength, to punish a mistake",
      "A move with a coach's note",
      "The move that left the opening book",
      "Best: the engine's own choice",
      "A costly move: it lost 10 or more points of winning chances",
      "A move that may be costly: the engine checks it when you ask",
    ]);
  });

  it("shows each meaning beside the list's own mark for it", () => {
    const html = renderToStaticMarkup(createElement(MoveMarksLegend, all));
    const marks = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, item = ""]) =>
      /<(?:span|svg)\b(?=[^>]*aria-hidden="true")(?=[^>]*data-mark="([^"]*)")(?=[^>]*class="([^"]*)")/
        .exec(item)
        ?.slice(1),
    );
    expect(marks).toEqual([
      ["mistake", expect.stringMatching(/lucide-graduation-cap .*text-warning/)],
      ["punished", expect.stringMatching(/lucide-swords .*text-warning/)],
      ["mistake", expect.stringMatching(/lucide-graduation-cap .*text-chance/)],
      ["punished", expect.stringMatching(/lucide-swords .*text-chance/)],
      ["full-strength", expect.stringMatching(/lucide-zap .*text-warning/)],
      ["note", expect.stringMatching(/lucide-message-square-text .*text-success/)],
      ["book-exit", expect.stringMatching(/lucide-book-open .*text-fg-muted/)],
      ["best", expect.stringMatching(/lucide-star .*text-success/)],
      ["costly", expect.stringMatching(/lucide-arrow-down .*text-warning/)],
      ["candidate", expect.stringMatching(/lucide-search .*text-fg-muted/)],
    ]);
  });

  it("gives each meaning its own shape, colour telling a lesson's kinds apart", () => {
    const html = renderToStaticMarkup(createElement(MoveMarksLegend, all));
    const shapes = [...html.matchAll(/<svg[^>]*class="lucide (lucide-[a-z-]+)/g)].map(([, shape]) => shape);
    expect(shapes).toHaveLength(10);
    // A mistake and a missed chance share theirs: two pairs.
    expect(new Set(shapes).size).toBe(8);
  });

  it("explains only the marks the game has", () => {
    expect(
      legend({
        ...all,
        mistake: false,
        punished: false,
        chanceGone: false,
        fullStrength: false,
        note: false,
        bookExit: false,
        best: false,
        costly: false,
        candidate: false,
      }),
    ).toEqual(["A lesson: a chance you missed"]);
    expect(
      legend({
        ...all,
        mistake: false,
        punished: false,
        chance: false,
        chanceGone: false,
        fullStrength: false,
        note: false,
        bookExit: false,
        candidate: false,
      }),
    ).toEqual([
      "Best: the engine's own choice",
      "A costly move: it lost 10 or more points of winning chances",
    ]);
  });
});

describe("MoveButton and LineButton", () => {
  const game = new Game(START);
  const [e4, e5, nf3] = GAME.slice(0, 3).map((uci) => game.push(uci));

  it("names a move with its number and colour", () => {
    if (!e5) throw new Error("no move");
    const html = renderToStaticMarkup(
      createElement(MoveButton, { move: e5, orientation: "white", children: "e5" }),
    );
    expect(spoken(html)).toEqual(["(Black's move 1: pawn to e5)"]);
  });

  it("names every move of a line", () => {
    if (!e4 || !e5 || !nf3) throw new Error("no move");
    const html = renderToStaticMarkup(
      createElement(LineButton, { moves: [e4, e5, nf3], orientation: "white", children: "1. e4 e5 2. Nf3" }),
    );
    expect(spoken(html)).toEqual([
      "(White's move 1: pawn to e4) (Black's move 1: pawn to e5) (White's move 2: knight to f3)",
    ]);
  });
});
