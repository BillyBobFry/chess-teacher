/**
 * The board of docs/spec/primitives.md: what it refuses, and its attack model, one row per
 * case. The model follows the Python prototype the core was ported from.
 */

import { describe, expect, it } from "vitest";
import { BoardError, Position, parseSquare, squareName, type Colour } from "../src/index.ts";

function errorOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof BoardError) return err.code;
    throw err;
  }
}

describe("reading a FEN", () => {
  // Each was once read as some other position (docs/spec/findings.md, F1).
  const invalid: [string, string][] = [
    ["nine squares on a rank", "4k3/8/8/8/8/8/8/R3K2RR w - - 0 1"],
    ["a 9", "rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["seven ranks", "rnbqkbnr/pppppppp/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
    ["an unknown piece letter", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNX w KQkq - 0 1"],
    ["a side to move that isn't w or b", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1"],
    ["two fields", "4k3/8/8/8/8/8/8/R3K3 w"],
    ["two spaces between fields", "4k3/8/8/8/8/8/8/R3K3  w - - 0 1"],
    ["castling rights out of order", "r3k3/8/8/8/8/8/8/R3K3 w qK - 0 1"],
    ["an en passant square off ranks 3 and 6", "4k3/8/8/8/8/8/8/R3K3 w - e4 0 1"],
    ["a halfmove clock that isn't a number", "4k3/8/8/8/8/8/8/R3K3 w - - x 1"],
    ["a fullmove number that isn't one", "4k3/8/8/8/8/8/8/R3K3 w - - 0 x"],
    ["nothing", ""],
  ];
  for (const [what, fen] of invalid) {
    it(`refuses ${what}`, () => expect(errorOf(() => new Position(fen))).toBe("invalid_fen"));
  }

  it("reads a FEN without the clocks as move 1", () => {
    const pos = new Position("4k3/8/8/8/8/8/8/R3K3 b - -");
    expect([pos.turn, pos.fullmoveNumber, pos.pieceAt(parseSquare("a1"))]).toEqual([
      "b",
      1,
      { type: "r", color: "w" },
    ]);
  });
});

describe("castling", () => {
  it("gives a side's castling rights as the FEN states them, king side first", () => {
    const pos = new Position("r3k2r/8/8/8/8/8/8/R3K2R w Kq - 0 1");
    expect([pos.castling("w"), pos.castling("b")]).toEqual([["k"], ["q"]]);
    expect(new Position("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1").castling("w")).toEqual(["k", "q"]);
    expect(new Position("4k3/8/8/8/8/8/8/R3K2R w - - 0 1").castling("w")).toEqual([]);
  });

  it("reads rights, not whether castling is legal now", () => {
    // The f1 bishop is in the way and the king is in check, and the right is still there.
    expect(new Position("4k3/8/8/8/8/8/4r3/4KB1R w K - 0 1").castling("w")).toEqual(["k"]);
  });
});

describe("king", () => {
  it("is null for a side with none, and refuses to pick one of two", () => {
    expect(new Position("4k3/8/8/8/8/8/8/8 w - - 0 1").king("w")).toBeNull();
    expect(errorOf(() => new Position("4k3/8/8/8/8/8/8/K3K3 w - - 0 1").king("w"))).toBe("several_kings");
  });
});

const cases: { rule: string; fen: string; sq: string; side: Colour; attackers: string[] }[] = [
  {
    rule: "a pinned piece still attacks off its pin line",
    // The e4 knight is pinned to the e1 king by the e8 rook, and still attacks d6.
    fen: "4r1k1/8/8/8/4N3/8/8/4K3 w - - 0 1",
    sq: "d6",
    side: "w",
    attackers: ["e4"],
  },
  {
    rule: "the king attacks a square the enemy defends",
    fen: "6k1/8/8/8/8/3r4/8/4K3 w - - 0 1",
    sq: "d2",
    side: "w",
    attackers: ["e1"],
  },
  {
    rule: "no x-rays: the rear piece of a battery stops at the front one",
    fen: "6k1/8/8/8/8/8/3R4/3QK3 w - - 0 1",
    sq: "d7",
    side: "w",
    attackers: ["d2"],
  },
  {
    rule: "attacking your own piece is defending it",
    fen: "6k1/8/8/8/8/8/3P4/3RK3 w - - 0 1",
    sq: "d2",
    side: "w",
    attackers: ["d1", "e1"],
  },
  {
    rule: "a pawn attacks diagonally forward, not its push square",
    fen: "6k1/8/8/8/8/8/3P4/4K3 w - - 0 1",
    sq: "d3",
    side: "w",
    attackers: [],
  },
  {
    rule: "a pawn on its own first rank attacks as usual",
    fen: "6k1/8/8/8/8/8/8/P3K3 w - - 0 1",
    sq: "b2",
    side: "w",
    attackers: ["a1"],
  },
  {
    rule: "en passant is not an attack on the pawn",
    fen: "6k1/8/8/3pP3/8/8/8/4K3 w - d6 0 2",
    sq: "d5",
    side: "w",
    attackers: [],
  },
];

describe("the attack model", () => {
  for (const c of cases) {
    it(c.rule, () => {
      expect(new Position(c.fen).attackers(c.side, parseSquare(c.sq)).map(squareName)).toEqual(c.attackers);
    });
  }
});
