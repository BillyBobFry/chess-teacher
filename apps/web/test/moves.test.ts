import { describe, expect, it } from "vitest";
import {
  boardAtStep,
  findMove,
  lineMoves,
  moveTitle,
  placeMoves,
  playableMoves,
  shortLineText,
} from "../src/lib/moves.ts";
import { figurines, splitMoves } from "../src/lib/notation.ts";

const moves = (text: string) =>
  splitMoves(text)
    .filter((s) => s.move)
    .map((s) => s.text);

describe("figurines", () => {
  it("shows a piece and a promotion as figurines, the rest as written", () => {
    expect(["12. Nf3", "12...Kxe7+", "Qh5#", "exd8=Q+", "e4", "O-O-O"].map(figurines)).toEqual([
      "12. ♘f3",
      "12...♔xe7+",
      "♕h5#",
      "exd8=♕+",
      "e4",
      "O-O-O",
    ]);
  });
});

describe("splitMoves", () => {
  it("picks out moves in a coach's explanation", () => {
    expect(
      moves(
        "On move 11 you played exd4, about 4 pawns worse than Nd2. After 11...Nh5, in the line 12. Bc7 Nxg3 13. Bxb6 Nxh1, your piece on d4 is undefended. O-O and e8=Q+ too.",
      ),
    ).toEqual(["exd4", "Nd2", "11...Nh5", "12. Bc7", "Nxg3", "13. Bxb6", "Nxh1", "d4", "O-O", "e8=Q+"]);
  });

  it("leaves ordinary words and numbers alone", () => {
    expect(moves("A pawn, 5 pawns down, Bach, a1b2, h9, Queen's side")).toEqual([]);
  });

  it("keeps all the text", () => {
    const text = "Nd2 was better than exd4.";
    expect(
      splitMoves(text)
        .map((s) => s.text)
        .join(""),
    ).toBe(text);
  });
});

describe("findMove", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  // Two lines from the start: 1. e4 e5 2. Nf3, and 1. d4 d5 2. Nf3 Nc6.
  const lines = [
    ...lineMoves(start, ["e2e4", "e7e5", "g1f3"]),
    ...lineMoves(start, ["d2d4", "d7d5", "g1f3", "b8c6"]),
  ];
  const found = (token: string) => findMove(token, lines, [])?.lan ?? null;

  it("finds a move by its number, colour and notation", () => {
    expect(found("1...e5")).toBe("e7e5");
    expect(found("1... e5")).toBe("e7e5");
    expect(found("1. d4")).toBe("d2d4");
  });

  it("finds a move named without a number when only one fits", () => {
    expect(found("Nc6")).toBe("b8c6");
    expect(found("Nc6+")).toBe("b8c6");
  });

  it("takes a bare square as a move only when it is one the text is about", () => {
    const e4 = lines[0]!;
    expect(findMove("e4", lines, [e4])?.lan).toBe("e2e4");
    expect(findMove("d4", lines, [e4])).toBeNull();
  });

  it("finds nothing when unsure", () => {
    expect(found("e4")).toBeNull(); // a bare square
    expect(found("2. Nf3")).toBeNull(); // the same move from two different positions
    expect(found("1. e5")).toBeNull(); // the wrong colour
    expect(found("Nc3")).toBeNull(); // in neither line
  });
});

describe("placeMoves", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const lines = [
    ...lineMoves(start, ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"]),
    ...lineMoves(start, ["d2d4", "d7d5"]),
  ];
  /** Each part as the text it covers, with a line's moves in long notation. */
  const parts = (text: string) =>
    placeMoves(text, lines, []).map((p) =>
      p.kind === "moves"
        ? { text: p.segments.map((s) => s.text).join(""), moves: p.moves.map((mv) => mv.lan) }
        : { [p.kind]: p.text },
    );

  it("joins moves written one after another into one line", () => {
    expect(parts("The engine expects 1...e5 2. Nf3 Nc6 3. Bb5, pinning nothing.")).toEqual([
      { text: "The engine expects " },
      { text: "1...e5 2. Nf3 Nc6 3. Bb5", moves: ["e7e5", "g1f3", "b8c6", "f1b5"] },
      { text: ", pinning nothing." },
    ]);
  });

  it("places a move that only its line makes certain", () => {
    // On its own a bare "d5" is taken as a square; straight after 1. d4 in a line it is 1...d5.
    expect(parts("1. d4 d5")).toEqual([{ text: "1. d4 d5", moves: ["d2d4", "d7d5"] }]);
  });

  it("keeps moves apart when something other than spaces is between them", () => {
    expect(parts("1...e5, then 2. Nf3")).toEqual([
      { text: "1...e5", moves: ["e7e5"] },
      { text: ", then " },
      { text: "2. Nf3", moves: ["g1f3"] },
    ]);
  });

  it("ends a line at a move that doesn't follow on from it", () => {
    expect(parts("1. e4 1. d4 Qh5")).toEqual([
      { text: "1. e4", moves: ["e2e4"] },
      { text: " " },
      { text: "1. d4", moves: ["d2d4"] },
      { text: " " },
      { unplaced: "Qh5" },
    ]);
  });
});

describe("playableMoves", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const sans = (line: string[]) => playableMoves(start, line).map((mv) => mv.san);

  it("plays a line out up to its first move that can't be played", () => {
    expect(sans(["e2e4", "e7e5", "g1f3"])).toEqual(["e4", "e5", "Nf3"]);
    // White's second move is played twice: the line stops before it, and the rest goes with it.
    expect(sans(["e2e4", "e7e5", "e2e4", "b8c6"])).toEqual(["e4", "e5"]);
    expect(sans(["e2e4", "not a move", "g1f3"])).toEqual(["e4"]);
  });

  it("is empty when the line's first move can't be played", () => {
    expect(sans(["e7e5", "g1f3"])).toEqual([]);
    expect(sans(["e1e8q"])).toEqual([]);
  });
});

describe("moveTitle", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  it("writes a move with its number, in the style of its colour", () => {
    expect(lineMoves(start, ["e2e4", "e7e5", "g1f3"]).map(moveTitle)).toEqual(["1. e4", "1… e5", "2. Nf3"]);
  });
});

describe("shortLineText", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  // Spaces inside a move are non-breaking, so the line wraps only between moves.
  const shown = (text: string) => text.replace(/\u00a0/g, "_");

  it("numbers the first move and each of White's", () => {
    expect(shown(shortLineText(lineMoves(start, ["e2e4", "e7e5", "g1f3"])))).toBe("1._e4 e5 2._Nf3");
    expect(shown(shortLineText(lineMoves(afterE4, ["e7e5", "g1f3", "b8c6"])))).toBe("1…_e5 2._Nf3 Nc6");
  });

  it("writes six plies in full and cuts a longer line after them", () => {
    const six = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6"];
    expect(shown(shortLineText(lineMoves(start, six)))).toBe("1._e4 e5 2._Nf3 Nc6 3._Bc4 Nf6");
    expect(shown(shortLineText(lineMoves(start, [...six, "d2d3"])))).toBe("1._e4 e5 2._Nf3 Nc6 3._Bc4 Nf6 …");
  });
});

describe("boardAtStep", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const line = lineMoves(start, ["e2e4", "e7e5", "g1f3"]);
  // The board as the player sees it: the position, the move marked as last, the move drawn.
  const board = (step: number, moves = line) => {
    const { fen, lastMove, arrow } = boardAtStep(start, moves, step);
    return { fen, lastMove: lastMove?.san ?? null, arrow: arrow?.san ?? null };
  };

  it("starts on the position before, with the first move to draw", () => {
    expect(board(0)).toEqual({ fen: start, lastMove: null, arrow: "e4" });
  });

  it("then shows the position after each move, marked as the last move, with nothing to draw", () => {
    expect(board(1)).toEqual({
      fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      lastMove: "e4",
      arrow: null,
    });
    expect(board(2)).toEqual({ fen: line[1]?.after, lastMove: "e5", arrow: null });
    expect(board(3)).toEqual({ fen: line[2]?.after, lastMove: "Nf3", arrow: null });
  });

  it("stays on the last move past the end, so a shorter line waits for a longer one", () => {
    expect(board(5)).toEqual(board(3));
  });

  it("shows an empty line as the position before, with nothing to draw", () => {
    expect(board(0, [])).toEqual({ fen: start, lastMove: null, arrow: null });
    expect(board(2, [])).toEqual({ fen: start, lastMove: null, arrow: null });
  });
});
