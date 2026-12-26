/**
 * Coach's notes (D18): which of the player's moves get one, and the check that drops a note
 * citing a move or square the position doesn't have.
 */

import {
  Game,
  MATE_SCORE,
  STANDARD_START,
  moveVerdicts,
  newSession,
  plyOf,
  shownLoss,
  winChance,
  type BestLine,
} from "@chess-teacher/core";
import { describe, expect, it } from "vitest";
import {
  checkNote,
  explainGame,
  noteCandidates,
  noteFacts,
  type NotedGame,
} from "../src/game-explanation.ts";
import { inLanguage } from "../src/explain.ts";
import type { LlmClient, LlmRequest } from "../src/llm-provider.ts";

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2, played as White.
const MOVES = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "c6d4", "f3e5", "d8g5", "e5f7", "g5g2"];
// White's side, after each move: 4. Nxe5 throws away 3.5 pawns and 5. Nxf7 four more.
const SCORES: (number | null)[] = [30, 30, 40, 40, 30, 150, -200, -200, -600, -600];

/** A game saved before best lines (version 12), unless `bestLines` says otherwise. */
const game = (
  fields: Partial<Pick<NotedGame, "scores" | "lessons" | "line" | "bestLines">> = {},
): NotedGame => ({
  startFen: STANDARD_START,
  moves: MOVES,
  userColour: "w" as const,
  line: 0,
  scores: SCORES,
  mateLines: [],
  bestLines: MOVES.map(() => null),
  lessons: [],
  ...fields,
});

/** A lesson on the move at `index` of the game's moves. */
const lessonAt = (index: number, line = 0) => ({ ply: plyOf(STANDARD_START) + index, line });

const indices = (g: NotedGame, max?: number) => noteCandidates(g, max).map((c) => c.moveIndex);

describe("which moves get a coach's note", () => {
  it("is the player's moves that lost a lot, in the order they were played", () => {
    expect(noteCandidates(game())).toEqual([
      { moveIndex: 6, move: "f3e5", before: 150, after: -200, basis: { kind: "scores" } },
      { moveIndex: 8, move: "e5f7", before: -200, after: -600, basis: { kind: "scores" } },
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
      { moveIndex: 8, move: "e5f7", before: -200, after: -(MATE_SCORE - 2), basis: { kind: "scores" } },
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
    expect(facts.prompt).toMatchObject({
      evaluation_before_the_move: "the student is 2 pawns behind",
      evaluation_after_the_move: "the student is 6 pawns behind",
    });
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

  it("passes a note that names an empty square the facts give only inside a move", () => {
    // 5. O-O d6 6. d3 Qh4: h4 is empty before and after the noted move.
    const g: NotedGame = { ...game(), moves: [...MOVES.slice(0, 8), "e1g1", "d7d6", "d2d3", "g5h4"] };
    const f = noteFacts(g, { moveIndex: 8, move: "e1g1", before: 0, after: -400, basis: { kind: "scores" } });
    expect(f.prompt.moves_played_in_the_game).toContain("Qh4");
    expect(checkNote({ headline: "O-O was slow", note: "The queen came to h4." }, f)).toBeNull();
  });

  it("passes a note that names a legal move to an empty square the facts don't mention", () => {
    expect(checkNote({ headline: "Nxf7 was hasty", note: "Ng4 was possible." }, facts)).toBeNull();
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
    const f = noteFacts(g, { moveIndex: 0, move: "a1a6", before: 0, after: -400, basis: { kind: "scores" } });
    expect(f.prompt.position_before_the_move).toContain("/b7/");
    expect(checkNote({ headline: "Ra6 was loose", note: "The square b7 was weak." }, f)).toMatch(/b7/);
  });

  it("reads the moves of the game from its start position", () => {
    expect(facts.fenBefore).toBe(new Game(STANDARD_START, MOVES.slice(0, 8)).fen);
  });
});

// The engine's best move before each of White's moves, as a save since version 12 keeps them:
// 4. Nxd4 instead of 4. Nxe5, and 5. Ng4 instead of 5. Nxf7.
const best = (move: string, score: number): BestLine => ({ move, line: [move], score });
const BEST_LINES: (BestLine | null)[] = MOVES.map((_, i) =>
  i === 6 ? best("f3d4", 120) : i === 8 ? best("e5g4", -150) : null,
);
const withBestLine = (index: number, line: BestLine | null) =>
  game({ bestLines: BEST_LINES.map((b, i) => (i === index ? line : b)) });

const FEN_BEFORE_NXF7 = new Game(STANDARD_START, MOVES.slice(0, 8)).fen;

describe("which moves get a coach's note, in a game saved with best lines", () => {
  it("never notes a move that was the engine's own choice, however much the scores say it lost", () => {
    // Its verdict calls it best: a note saying it cost winning chances would contradict the list.
    expect(indices(withBestLine(8, best("e5f7", -150)))).toEqual([6]);
  });

  it("notes the same loss where the engine's best move was another", () => {
    expect(indices(withBestLine(8, best("e5g4", -150)))).toEqual([6, 8]);
  });

  it("picks by the scores alone where the save has no best line for the move", () => {
    expect(indices(withBestLine(8, null))).toEqual([6, 8]);
  });

  it("doesn't count a move it skips towards the most it writes", () => {
    // Knights out and back, White's six moves each losing 3 pawns that Black's give back.
    const moves = Array.from({ length: 13 }, (_, i) => ["g1f3", "g8f6", "f3g1", "f6g8"][i % 4] ?? "");
    const scores = moves.map((_, i) => (i > 0 && i % 2 === 0 ? -300 : 0));
    const g: NotedGame = {
      ...game(),
      moves,
      scores,
      bestLines: moves.map((m, i) => (i === 2 ? best(m, -300) : null)),
    };
    expect(indices(g, 5)).toEqual([4, 6, 8, 10, 12]);
  });
});

describe("the figures a coach's note quotes", () => {
  it("are the move's verdict's, where the save has the engine's best move", () => {
    const g = game({ bestLines: BEST_LINES });
    const verdict = moveVerdicts({ ...g, openingChoice: undefined }, g).find((v) => v.index === 6);
    if (verdict?.kind !== "costly") throw new Error("expected 4. Nxe5 to be costly");
    const { before, after, points } = verdict.shown;
    const [nxe5] = noteCandidates(g);
    if (!nxe5) throw new Error("expected a note");
    expect(noteFacts(g, nxe5).prompt.winning_chances).toEqual(
      `${before}% with the engine's best move, ${after}% after the move played: ${points} points lost`,
    );
    expect(verdict.shown).toEqual(shownLoss(winChance(120), winChance(-200)));
  });

  it("tell the coach what the engine's best move would have given, without naming it", () => {
    const g = game({ bestLines: BEST_LINES });
    const nxf7 = noteCandidates(g).find((c) => c.moveIndex === 8);
    if (!nxf7) throw new Error("expected a note");
    const shown = shownLoss(winChance(-150), winChance(-600));
    expect(nxf7.basis).toEqual({ kind: "bestLine", score: -150 });
    expect(noteFacts(g, nxf7).prompt).toEqual({
      move_played: "Nxf7",
      move_number: 5,
      player_colour: "White",
      position_before_the_move: FEN_BEFORE_NXF7,
      evaluation_with_the_engines_best_move: "the student is 1.5 pawns behind",
      evaluation_after_the_move: "the student is 6 pawns behind",
      winning_chances: `${shown.before}% with the engine's best move, ${shown.after}% after the move played: ${shown.points} points lost`,
      moves_played_in_the_game: "5. Nxf7 Qxg2",
      predicted_mate_after_the_move: null,
    });
  });

  it("are the saved evaluations either side of the move in a game saved before best lines, as before", () => {
    const [, nxf7] = noteCandidates(game());
    if (!nxf7) throw new Error("expected a note");
    expect(noteFacts(game(), nxf7).prompt).toEqual({
      move_played: "Nxf7",
      move_number: 5,
      player_colour: "White",
      position_before_the_move: FEN_BEFORE_NXF7,
      evaluation_before_the_move: "the student is 2 pawns behind",
      evaluation_after_the_move: "the student is 6 pawns behind",
      winning_chances: "32% before the move, 10% after it",
      moves_played_in_the_game: "5. Nxf7 Qxg2",
      predicted_mate_before_the_move: null,
      predicted_mate_after_the_move: null,
    });
  });

  it("are the evaluations either side of the move where the save has no best line for it", () => {
    expect(noteCandidates(withBestLine(8, null)).map((c) => c.basis)).toEqual([
      { kind: "bestLine", score: 120 },
      { kind: "scores" },
    ]);
  });

  it("are the evaluations either side of the move where the best line gives less than the move played", () => {
    // A save's best lines are the client's (D4): one worse than the move played measures no loss.
    const g = withBestLine(8, best("e5g4", -700));
    const nxf7 = noteCandidates(g).find((c) => c.moveIndex === 8);
    if (!nxf7) throw new Error("expected a note");
    expect(nxf7.basis).toEqual({ kind: "scores" });
    expect(noteFacts(g, nxf7).prompt.winning_chances).toEqual("32% before the move, 10% after it");
  });

  it("never lose more than 100 points, however absurd the best line's score", () => {
    const g = withBestLine(8, best("e5g4", 2_000_000_000));
    const nxf7 = noteCandidates(g).find((c) => c.moveIndex === 8);
    if (!nxf7) throw new Error("expected a note");
    expect(noteFacts(g, nxf7).prompt.winning_chances).toEqual(
      "100% with the engine's best move, 10% after the move played: 90 points lost",
    );
  });

  it("say a mate with no count worth saying when a best line's score is past any real mate", () => {
    const g = withBestLine(8, best("e5g4", 2_000_000_000));
    const nxf7 = noteCandidates(g).find((c) => c.moveIndex === 8);
    if (!nxf7) throw new Error("expected a note");
    expect(noteFacts(g, nxf7).prompt).toMatchObject({
      evaluation_with_the_engines_best_move: "the student has a forced mate",
    });
  });

  it("count a mate the engine's best move had as winning chances, and say it in words", () => {
    const g = withBestLine(8, best("e5g4", MATE_SCORE - 3));
    const nxf7 = noteCandidates(g).find((c) => c.moveIndex === 8);
    if (!nxf7) throw new Error("expected a note");
    const shown = shownLoss(winChance(MATE_SCORE - 3), winChance(-600));
    expect(noteFacts(g, nxf7).prompt).toMatchObject({
      evaluation_with_the_engines_best_move: "the student can force mate in 2",
      winning_chances: `${shown.before}% with the engine's best move, ${shown.after}% after the move played: ${shown.points} points lost`,
    });
  });

  it("count a mate allowed as winning chances", () => {
    const scores = [...SCORES];
    scores[8] = -(MATE_SCORE - 2);
    const g = game({ scores, bestLines: BEST_LINES });
    const nxf7 = noteCandidates(g).find((c) => c.moveIndex === 8);
    if (!nxf7) throw new Error("expected a note");
    const shown = shownLoss(winChance(-150), winChance(-(MATE_SCORE - 2)));
    expect(noteFacts(g, nxf7).prompt).toMatchObject({
      evaluation_after_the_move: "the opponent can force mate in 1",
      winning_chances: `${shown.before}% with the engine's best move, ${shown.after}% after the move played: ${shown.points} points lost`,
    });
  });

  it("are the verdict's for Black too", () => {
    // Black's side, after each move: 4... Qg5 lets White's knight run riot.
    const g: NotedGame = {
      ...game(),
      userColour: "b",
      scores: [-30, -30, -40, -40, -30, 0, 100, -300, -300, -300],
      bestLines: MOVES.map((_, i) => (i === 7 ? best("d8e7", 150) : null)),
    };
    const verdict = moveVerdicts({ ...g, openingChoice: undefined }, g).find((v) => v.index === 7);
    if (verdict?.kind !== "costly") throw new Error("expected 4... Qg5 to be costly");
    const [qg5] = noteCandidates(g);
    if (!qg5) throw new Error("expected a note");
    const { before, after, points } = verdict.shown;
    expect(noteFacts(g, qg5).prompt).toMatchObject({
      move_played: "Qg5",
      move_number: 4,
      player_colour: "Black",
      evaluation_with_the_engines_best_move: "the student is 1.5 pawns ahead",
      evaluation_after_the_move: "the student is 3 pawns behind",
      winning_chances: `${before}% with the engine's best move, ${after}% after the move played: ${points} points lost`,
    });
  });

  it("are the verdict's for a move the verdict leaves silent", () => {
    // The scores say 4. Nxe5 lost 3.5 pawns, but the engine's best move had only 1.5 pawns less.
    const g = withBestLine(6, best("f3d4", -150));
    const verdict = moveVerdicts({ ...g, openingChoice: undefined }, g).find((v) => v.index === 6);
    expect(verdict?.kind).toEqual("silent");
    const [nxe5] = noteCandidates(g);
    if (nxe5?.moveIndex !== 6) throw new Error("expected a note on 4. Nxe5");
    const shown = shownLoss(winChance(-150), winChance(-200));
    expect(noteFacts(g, nxe5).prompt.winning_chances).toEqual(
      `${shown.before}% with the engine's best move, ${shown.after}% after the move played: ${shown.points} points lost`,
    );
  });
});

describe("what the coach is asked for a note", () => {
  /** The requests a game's explanation makes, each answered with a note that passes. */
  const requests = async (fields: Pick<NotedGame, "bestLines">) => {
    const seen: LlmRequest[] = [];
    const client: LlmClient = {
      complete: async (req) => {
        seen.push(req);
        return {
          text: JSON.stringify({ headline: "A costly move", note: "It cost a lot." }),
          model: "fake",
          inputTokens: 0,
          outputTokens: 0,
          stop: "end",
        };
      },
    };
    const state = { ...newSession({ userColour: "w" }), moves: MOVES, scores: SCORES, ...fields };
    await explainGame(client, "fake", state, new Set(), "en-GB", null);
    return seen;
  };

  it("never calls the best move's figure the position before the move", async () => {
    const seen = await requests({ bestLines: BEST_LINES });
    expect(seen.length).toEqual(2);
    for (const req of seen) {
      expect(req.system).not.toMatch(/before the move|changed with the move/);
      expect(req.user).not.toMatch(/evaluation_before|% before the move/);
      expect(req.user).toMatch(/with the engine's best move/);
    }
  });

  it("tells the coach a small loss is not a blunder, where the figures are the verdict's", async () => {
    const small = /A small loss is not a blunder/;
    const withBest = await requests({ bestLines: BEST_LINES });
    const oldSave = await requests({ bestLines: MOVES.map(() => null) });
    expect(withBest.every((req) => small.test(req.system))).toBe(true);
    expect(oldSave.some((req) => small.test(req.system))).toBe(false);
  });

  it("asks for a game saved before best lines' notes exactly as before", async () => {
    // Note prompt version 1, as it was before notes quoted their verdict's figures.
    const v1 = `You are a friendly chess coach. Your student knows how the pieces move but \
not the strategy (rated about 600 to 1400). You will receive one of their moves from a finished \
game, the position before it, and what a chess engine measured during the game: how the \
evaluation and the student's winning chances changed with the move. Every fact is correct. No \
lesson covers this move, so you are writing a short note on it, not a lesson.

- "moves_played_in_the_game" are the real moves, starting with "move_played": describe them as \
events in the game.
- "predicted_mate_before_the_move" and "predicted_mate_after_the_move", when present, are the \
engine's predictions: any of their moves that isn't in the real game has NOT happened, so \
describe it conditionally.
- No better move is given. Don't name one, and don't claim a reason the facts don't show: say \
what the move cost and, only if the moves played show it plainly, what it allowed.

Fill in two short parts:
- "headline": what the move did, in at most 10 words. No move sequences.
- "note": 1–2 sentences, at most 45 words.
Do not mention any move or square that isn't in the facts or on the board. Mention at most one \
short sequence of up to three moves. Plain text in each part: no markdown.`;
    const seen = await requests({ bestLines: MOVES.map(() => null) });
    expect(seen.length).toEqual(2);
    for (const req of seen) expect(req.system).toEqual(inLanguage(v1, "en-GB"));
  });

  it("calls a game saved before best lines' figures the evaluations before and after the move", async () => {
    const seen = await requests({ bestLines: MOVES.map(() => null) });
    expect(seen.length).toEqual(2);
    for (const req of seen) {
      expect(req.system).toMatch(
        /how the evaluation and the student's winning chances changed with the move/,
      );
      expect(req.user).toMatch(/% before the move/);
    }
  });
});
