import { Chess, type Move } from "chess.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Board, movable } from "../src/components/Board.tsx";

// 1. e4 e5 2. Nf3 Nc6, White to move.
const ITALIAN = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
// White knights on c3 and e3, both attacking Black's pawn on d5; the e3 knight also guards f5.
const KNIGHTS = "4k3/8/8/3p1P2/8/2N1N3/8/4K3 w - - 0 1";
// White can castle short.
const CASTLE = "4k3/8/8/8/8/8/8/4K2R w K - 0 1";
// White's pawn on b7 can promote.
const PROMOTION = "4k3/1P6/8/8/8/8/8/4K3 w - - 0 1";

/** The position after `uci` is held on `fen`, and the held move, as the game shows them. */
function held(fen: string, uci: string): { drawn: Chess; move: Move } {
  const drawn = new Chess(fen);
  const move = drawn.move(uci);
  return { drawn, move };
}

describe("a board with a held move", () => {
  it("picks the held piece up where it is drawn, and moves it from where it stood", () => {
    const { drawn, move } = held(ITALIAN, "f1c4");
    const moves = movable(drawn, move);
    expect(moves.pieceAt("c4")).toMatchObject({ type: "b", color: "w" });
    const targets = moves.movesFrom("c4");
    expect(targets.map((mv) => mv.to)).toContain("b5");
    // Choosing another square puts a move from the bishop's real square in the held one's place.
    expect(targets.find((mv) => mv.to === "b5")?.lan).toBe("f1b5");
  });

  it("treats the square the held piece left as empty", () => {
    const { drawn, move } = held(ITALIAN, "f1c4");
    const moves = movable(drawn, move);
    expect(moves.pieceAt("f1")).toBeUndefined();
    expect(moves.movesFrom("f1")).toEqual([]);
  });

  it("lets another piece take on the square the held piece is drawn on", () => {
    const { drawn, move } = held(KNIGHTS, "c3d5");
    const moves = movable(drawn, move);
    expect(moves.movesFrom("e3").find((mv) => mv.to === "d5")?.lan).toBe("e3d5");
    // The held knight's own square is not a target of its own: that is the move held.
    expect(moves.movesFrom("d5").map((mv) => mv.to)).not.toContain("d5");
    expect(moves.movesFrom("d5").map((mv) => mv.lan)).toContain("c3b5");
  });

  it("offers no move onto a square another of the player's pieces stands on", () => {
    const { drawn, move } = held(KNIGHTS, "c3d5");
    expect(
      movable(drawn, move)
        .movesFrom("e3")
        .map((mv) => mv.to),
    ).not.toContain("f5");
  });

  it("lets the king go to the square its castling rook is drawn on", () => {
    const { drawn, move } = held(CASTLE, "e1g1");
    const moves = movable(drawn, move);
    expect(moves.pieceAt("g1")).toMatchObject({ type: "k", color: "w" });
    expect(moves.movesFrom("g1").find((mv) => mv.to === "f1")?.lan).toBe("e1f1");
  });

  it("picks the castling rook up where it is drawn, and moves it from where it stood", () => {
    const { drawn, move } = held(CASTLE, "e1g1");
    const moves = movable(drawn, move);
    expect(moves.pieceAt("f1")).toMatchObject({ type: "r", color: "w" });
    expect(moves.pieceAt("h1")).toBeUndefined();
    expect(moves.movesFrom("f1").find((mv) => mv.to === "g1")?.lan).toBe("h1g1");
  });

  it("names a promoted pawn as the piece it is drawn as", () => {
    const { drawn, move } = held(PROMOTION, "b7b8q");
    expect(movable(drawn, move).pieceAt("b8")).toMatchObject({ type: "q", color: "w" });
  });

  it("moves as drawn when no move is held", () => {
    const moves = movable(new Chess(ITALIAN), null);
    expect(moves.pieceAt("f1")).toMatchObject({ type: "b" });
    expect(moves.movesFrom("f1").find((mv) => mv.to === "c4")?.lan).toBe("f1c4");
  });

  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const render = (heldUci: string | null) => {
    const game = new Chess("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    for (const uci of ["e2e4", "e7e5", "g1f3"]) game.move(uci);
    const lastMove = game.move("b8c6");
    const heldMove = heldUci ? game.move(heldUci) : null;
    const html = renderToStaticMarkup(
      createElement(Board, {
        id: "main",
        label: "Game board",
        fen: game.fen(),
        orientation: "white",
        focusable: true,
        onMove: () => true,
        lastMove,
        heldMove,
      }),
    );
    return html.replaceAll("&#x27;", "'");
  };

  it("says the opponent's last move, not the held one", () => {
    const html = render("f1c4");
    expect(html).toContain("Black's last move: knight to c6");
    expect(html).not.toContain("White's last move");
    // Cancelled, the board says the same: nothing new was played.
    expect(render(null)).toContain("Black's last move: knight to c6");
  });

  /** The markup of `square` on the board's picture. */
  const square = (html: string, sq: string) =>
    html.split('id="main-square-').find((part) => part.startsWith(`${sq}"`));

  it("pulses the held piece where it is drawn, and nothing when no move is held", () => {
    const html = render("f1c4");
    expect(square(html, "c4")).toContain('data-held="true"');
    // The square it left has no piece to pulse, and the board's other pieces are played.
    expect(html.match(/data-held="true"/g)).toHaveLength(1);
    expect(render(null)).not.toContain('data-held="true"');
  });

  it("reads the held piece where it is drawn, and marks the held move as held, not as the last", () => {
    const html = render("f1c4");
    expect(html).toContain(">c4, white bishop, held move<");
    expect(html).toContain(">f1, empty, held move<");
    expect(html).not.toContain("last move<");
    expect(render(null)).toContain(">c6, black knight, last move<");
  });
});
