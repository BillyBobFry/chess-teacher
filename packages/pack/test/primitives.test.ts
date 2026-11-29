/**
 * The attack model of docs/spec/primitives.md, one row per case, checked on the pack's board
 * and on the core's (which the spec was written from).
 */

import { describe, expect, it } from "vitest";
import { Position as CorePosition, parseSquare, squareName, type Colour } from "@chess-teacher/core";
import { Position } from "../src/index.ts";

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
      expect(new Position(c.fen).attackers(c.sq, c.side)).toEqual(c.attackers);
      expect(new CorePosition(c.fen).attackers(c.side, parseSquare(c.sq)).map(squareName)).toEqual(
        c.attackers,
      );
    });
  }
});

describe("king", () => {
  it("refuses to pick a king when a side has two", () => {
    const fen = "4k3/8/8/8/8/8/8/K3K3 w - - 0 1";
    expect(() => new Position(fen).king("w")).toThrow(/2 kings/);
    expect(() => new CorePosition(fen).king("w")).toThrow(/2 kings/);
  });
});
