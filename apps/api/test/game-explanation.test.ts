/**
 * Coach's notes (D18): which of the player's moves get one, and the check that drops a note
 * citing a move or square the position doesn't have.
 */

import { Game, MATE_SCORE, STANDARD_START, plyOf } from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import { checkNote, noteCandidates, noteFacts, type NotedGame } from "../src/game-explanation.ts";

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2, played as White.
const MOVES = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "c6d4", "f3e5", "d8g5", "e5f7", "g5g2"];
// White's side, after each move: 4. Nxe5 throws away 3.5 pawns and 5. Nxf7 four more.
const SCORES: (number | null)[] = [30, 30, 40, 40, 30, 150, -200, -200, -600, -600];

const game = (fields: Partial<Pick<NotedGame, "scores" | "lessons" | "line">> = {}): NotedGame => ({
  startFen: STANDARD_START,
  moves: MOVES,
  userColour: "w" as const,
  line: 0,
  scores: SCORES,
  mateLines: [],
  lessons: [],
  ...fields,
});

/** A lesson on the move at `index` of the game's moves. */
const lessonAt = (index: number, line = 0) => ({ ply: plyOf(STANDARD_START) + index, line });

const indices = (g: NotedGame, max?: number) => noteCandidates(g, max).map((c) => c.moveIndex);

describe("which moves get a coach's note", () => {
  it("is the player's moves that lost a lot, in the order they were played", () => {
    expect(noteCandidates(game())).toEqual([
      { moveIndex: 6, move: "f3e5", before: 150, after: -200 },
      { moveIndex: 8, move: "e5f7", before: -200, after: -600 },
    ]);
  });

  it("skips a move a lesson already teaches", () => {
    expect(indices(game({ lessons: [lessonAt(6)] }))).toEqual([8]);
  });

  it("still notes a move whose lesson is on a line the player left behind", () => {
    expect(indices(game({ lessons: [lessonAt(6, 1)], line: 0 }))).toEqual([6, 8]);
  });

  it("keeps the moves that lost most when there are more than it writes", () => {
    expect(indices(game(), 1)).toEqual([8]);
  });

  it("never notes the opponent's moves", () => {
    // Black's 4... Qg5 costs White 7 pawns, not White's own move: no note on it.
    const scores = [...SCORES];
    scores[7] = -900;
    expect(indices(game({ scores }))).toEqual([6]);
  });

  it("needs a saved evaluation on both sides of the move", () => {
    const scores = [...SCORES];
    scores[5] = null;
    expect(indices(game({ scores }))).toEqual([8]);
  });

  it("doesn't note a move that leaves a won game still won", () => {
    // From 9 pawns up to 7: a big number, but the game is as won as it was.
    expect(indices(game({ scores: [30, 30, 40, 40, 30, 900, 700, 700, 700, 700] }))).toEqual([]);
  });

  it("counts a mate allowed as a loss, however the mate is scored", () => {
    const scores = [...SCORES];
    scores[8] = -(MATE_SCORE - 2);
    expect(noteCandidates(game({ scores }), 1)).toEqual([
      { moveIndex: 8, move: "e5f7", before: -200, after: -(MATE_SCORE - 2) },
    ]);
  });
});

describe("checking a coach's note", () => {
  const [candidate] = noteCandidates(game(), 1);
  if (!candidate) throw new Error("expected a note");
  const facts = noteFacts(game(), candidate);

  it("gives the coach the move, the evaluations, and the moves really played after it", () => {
    expect(facts.prompt).toMatchObject({
      move_played: "Nxf7",
      move_number: 5,
      player_colour: "White",
      moves_played_in_the_game: "5. Nxf7 Qxg2",
    });
    expect(facts.prompt.evaluation_before_the_move).toContain("2 pawns");
    expect(facts.prompt.evaluation_after_the_move).toContain("6 pawns");
  });

  it("passes a note that names only the move, the real moves and legal ones", () => {
    const note = {
      headline: "Nxf7 lost the knight's support",
      note: "After Qxg2 the rook on h1 is attacked; Qe2 was possible.",
    };
    expect(checkNote(note, facts)).toBeNull();
  });

  it("drops a note that cites a move that isn't legal there", () => {
    const note = { headline: "Nxf7 missed a mate", note: "Qxh7 would have mated." };
    expect(checkNote(note, facts)).toMatch(/Qxh7/);
  });

  it("drops a note that names an empty square the facts don't mention", () => {
    const note = { headline: "Nxf7 was hasty", note: "The square a6 was weak." };
    expect(checkNote(note, facts)).toMatch(/a6/);
  });

  it("checks castling written with zeros as castling", () => {
    expect(checkNote({ headline: "Nxf7 was hasty", note: "0-0 kept the king safe." }, facts)).toBeNull();
    expect(checkNote({ headline: "Nxf7 was hasty", note: "0-0-0 kept the king safe." }, facts)).toMatch(
      /0-0-0/,
    );
  });

  it("checks a move written with a lowercase piece letter as that piece's move", () => {
    expect(checkNote({ headline: "Nxf7 missed a mate", note: "qxh7 would have mated." }, facts)).toMatch(
      /qxh7/,
    );
    expect(
      checkNote({ headline: "nxf7 was hasty", note: "After Qxg2 the rook is attacked." }, facts),
    ).toBeNull();
  });

  it("drops a note that names an empty square only the position's FEN spells out", () => {
    // Rank 7 of this position reads "b7": a bishop on a7, and b7 empty.
    const start = "4k3/b7/8/8/8/8/8/R3K3 w - - 0 1";
    const g: NotedGame = { ...game(), startFen: start, moves: ["a1a6"], scores: [0, -400] };
    const f = noteFacts(g, { moveIndex: 0, move: "a1a6", before: 0, after: -400 });
    expect(f.prompt.position_before_the_move).toContain("/b7/");
    expect(checkNote({ headline: "Ra6 was loose", note: "The square b7 was weak." }, f)).toMatch(/b7/);
  });

  it("reads the moves of the game from its start position", () => {
    expect(facts.fenBefore).toBe(new Game(STANDARD_START, MOVES.slice(0, 8)).fen);
  });
});
