import { Game, type RuleLesson } from "@chess-teacher/core";
import type * as ReactModule from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as BoardModule from "../src/components/Board.tsx";
import type { Board } from "../src/components/Board.tsx";
import { Futures, lessonFutures } from "../src/components/Futures.tsx";
import { BlockLineButton, LineButton } from "../src/components/MoveButton.tsx";
import type * as PopoverModule from "../src/ui/Popover.tsx";

type BoardProps = Parameters<typeof Board>[0];

// A static render can't press the stepper, so each test sets the step the steppers start on and
// reads the boards they show there.
const at = vi.hoisted(() => ({ step: 0, boards: [] as BoardProps[] }));

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof ReactModule>();
  // The steppers keep their step in `useState(0)`; nothing else in these renders starts at 0.
  const useState = (initial: unknown) => (initial === 0 ? [at.step, () => {}] : react.useState(initial));
  return { ...react, useState };
});

vi.mock("../src/components/Board.tsx", async (importOriginal) => ({
  ...(await importOriginal<typeof BoardModule>()),
  Board: (props: BoardProps) => {
    at.boards.push(props);
    return null;
  },
}));

// Open, so the line's board is rendered.
vi.mock("../src/ui/Popover.tsx", async (importOriginal) => ({
  ...(await importOriginal<typeof PopoverModule>()),
  Popover: ({ children }: { children: unknown }) => children,
}));

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const game = new Game(START);
// 1. e4 e5 2. Nf3
const [e4, e5, nf3] = ["e2e4", "e7e5", "g1f3"].map((uci) => game.push(uci));
// 1. d4
const d4 = new Game(START).push("d2d4");

/** A board as the player sees it: the position, the move marked as last, the arrows. */
const seen = ({ fen, lastMove, arrows }: BoardProps) => ({ fen, lastMove: lastMove?.san ?? null, arrows });

/** The boards a component shows at `step`, by id. */
function boardsAt(step: number, element: Parameters<typeof renderToStaticMarkup>[0]) {
  at.step = step;
  at.boards = [];
  renderToStaticMarkup(element);
  return at.boards;
}

describe("the futures, stepped", () => {
  const lesson = (bestLine: string[]): RuleLesson => ({
    source: "rule",
    rule: "chess-teacher/opening/early_queen",
    packVersion: 1,
    squares: [],
    facts: {},
    text: { "en-GB": { title: "Develop before the queen", text: "The queen came out early." } },
    engine: "required",
    id: 1,
    line: 0,
    ply: 0,
    userColour: "w",
    fenBefore: START,
    userMove: "e2e4",
    bestMove: bestLine[0] ?? "e2e4",
    bestScore: 0,
    userScore: 0,
    kind: "consequence",
    userLine: ["e2e4", "e7e5", "g1f3"],
    bestLine,
    status: "triggered",
    resolvedPly: null,
    trigger: null,
    deferred: false,
    revealed: false,
    chanceMove: null,
  });

  /** Each line's board at `step`: yours, then the better one. */
  const futures = (step: number, bestLine: string[]) => {
    const boards = boardsAt(
      step,
      createElement(Futures, { ...lessonFutures(lesson(bestLine), []), end: null }),
    );
    return ["yours-1", "better-1"].map((id) => {
      const board = boards.find((b) => b.id === id);
      return board && seen(board);
    });
  };

  it("starts before the mistake, each line's first move an arrow of its own kind", () => {
    expect(futures(0, ["d2d4"])).toEqual([
      { fen: START, lastMove: null, arrows: [{ from: "e2", to: "e4", kind: "yours" }] },
      { fen: START, lastMove: null, arrows: [{ from: "d2", to: "d4", kind: "better" }] },
    ]);
  });

  it("then shows each line after its nth move, marked as the last move, with no arrow", () => {
    expect(futures(1, ["d2d4"])).toEqual([
      { fen: e4?.after, lastMove: "e4", arrows: [] },
      { fen: d4.after, lastMove: "d4", arrows: [] },
    ]);
    expect(futures(2, ["d2d4"])[0]).toEqual({ fen: e5?.after, lastMove: "e5", arrows: [] });
  });

  it("keeps a shorter line on its last move while the longer one goes on", () => {
    expect(futures(3, ["d2d4"])).toEqual([
      { fen: nf3?.after, lastMove: "Nf3", arrows: [] },
      { fen: d4.after, lastMove: "d4", arrows: [] },
    ]);
  });

  it("shows an empty line as the position before, with no arrow", () => {
    expect(futures(0, [])[1]).toEqual({ fen: START, lastMove: null, arrows: [] });
    expect(futures(2, [])[1]).toEqual({ fen: START, lastMove: null, arrows: [] });
  });
});

describe.each([
  ["in a sentence", LineButton],
  ["on a line of its own", BlockLineButton],
])("a line's popover, stepped, %s", (_, button) => {
  const popover = (step: number) => {
    if (!e4 || !e5 || !nf3) throw new Error("no move");
    const element = createElement(button, {
      moves: [e4, e5, nf3],
      orientation: "white",
      children: "1. e4 e5 2. Nf3",
    });
    return boardsAt(step, element).map((board) => ({ label: board.label, ...seen(board) }));
  };

  it("starts before the first move, with it as an arrow", () => {
    expect(popover(0)).toEqual([
      {
        label: "Board before 1. e4",
        fen: START,
        lastMove: null,
        arrows: [{ from: "e2", to: "e4", kind: "move" }],
      },
    ]);
  });

  it("then shows the board after each move, marked as the last move, with no arrow", () => {
    expect(popover(1)).toEqual([{ label: "Board after 1. e4", fen: e4?.after, lastMove: "e4", arrows: [] }]);
    expect(popover(2)).toEqual([{ label: "Board after 1… e5", fen: e5?.after, lastMove: "e5", arrows: [] }]);
    expect(popover(3)).toEqual([
      { label: "Board after 2. Nf3", fen: nf3?.after, lastMove: "Nf3", arrows: [] },
    ]);
  });
});
