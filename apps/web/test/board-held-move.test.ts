import { Chess, type Move } from "chess.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Board, movable } from "../src/components/Board.tsx";

// 1. e4 e5 2. Nf3 Nc6, White to move.
const ITALIAN = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
// White knights on c3 and e3, both attacking Black's pawn on d5.
const KNIGHTS = "4k3/8/8/3p4/8/2N1N3/8/4K3 w - - 0 1";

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

  it("offers no move onto a square the player's own piece is drawn on", () => {
    const { drawn, move } = held(KNIGHTS, "c3d5");
    const moves = movable(drawn, move);
    // Before the held move the e3 knight could take on d5, where the held knight now stands.
    expect(moves.movesFrom("e3").map((mv) => mv.to)).not.toContain("d5");
    // Nor is the held knight's own square a target of its own.
    expect(moves.movesFrom("d5").map((mv) => mv.to)).not.toContain("d5");
    expect(moves.movesFrom("d5").map((mv) => mv.lan)).toContain("c3b5");
  });

  it("moves as drawn when no move is held", () => {
    const moves = movable(new Chess(ITALIAN), null);
    expect(moves.pieceAt("f1")).toMatchObject({ type: "b" });
    expect(moves.movesFrom("f1").find((mv) => mv.to === "c4")?.lan).toBe("f1c4");
  });

  const render = (heldUci: string | null) => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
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
    vi.unstubAllGlobals();
    return html.replaceAll("&#x27;", "'");
  };

  it("says the opponent's last move, not the held one", () => {
    const html = render("f1c4");
    expect(html).toContain("Black's last move: knight to c6");
    expect(html).not.toContain("White's last move");
    // Cancelled, the board says the same: nothing new was played.
    expect(render(null)).toContain("Black's last move: knight to c6");
  });

  it("reads the held piece where it is drawn, and marks the held move as the last", () => {
    const html = render("f1c4");
    expect(html).toContain(">c4, white bishop, last move<");
    expect(html).toContain(">f1, empty, last move<");
    expect(html).toContain(">c6, black knight<");
  });
});
