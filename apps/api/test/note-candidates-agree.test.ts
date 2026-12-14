/**
 * A game saved before best lines ranks its moves for move verdicts by the rule a coach's note
 * uses (D18), and the core repeats that rule's constants (`moveCandidates`, architecture §5.4):
 * the two must pick the same moves.
 */

import { MATE_SCORE, STANDARD_START, moveCandidates } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { noteCandidates, type NotedGame } from "../src/game-explanation.ts";

// 1. e4 e5 2. Nf3, played as White: 2. Nf3 is judged from the score after 1...e5.
const MOVES = ["e2e4", "e7e5", "g1f3"];

const SCORES = [
  ...Array.from({ length: 81 }, (_, i) => (i - 40) * 25),
  MATE_SCORE - 3,
  MATE_SCORE - 9,
  -(MATE_SCORE - 4),
];

describe("move verdicts' candidates and coach's notes", () => {
  it("pick the same moves from the same scores", () => {
    const picked: [boolean, boolean][] = [];
    for (const before of SCORES)
      for (const after of SCORES) {
        const game: NotedGame = {
          startFen: STANDARD_START,
          moves: MOVES,
          userColour: "w",
          line: 0,
          scores: [0, before, after],
          mateLines: [],
          lessons: [],
        };
        const oldSave = { moves: MOVES, scores: game.scores, bestLines: [null, null, null] };
        picked.push([noteCandidates(game, Infinity).length > 0, moveCandidates(game, oldSave).length > 0]);
      }
    expect(picked.filter(([noted, candidate]) => noted !== candidate)).toEqual([]);
    // Both kinds occur, so the agreement is about something.
    expect(new Set(picked.map(([noted]) => noted))).toEqual(new Set([true, false]));
  });
});
