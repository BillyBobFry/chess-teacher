/** Judging a game's moves with several packs' rules, as a session does (book.ts). */

import { describe, expect, it } from "vitest";
import type { RuleJudge } from "@chess-teacher/core";
import {
  Replay,
  RuleBook,
  STANDARD_START,
  loadPack,
  moveFacts,
  type JudgeError,
  type MoveFacts,
} from "../src/index.ts";
import { packs } from "./packs.ts";

const ours = packs.map(({ pack }) => pack);

/** A book of our packs that keeps what it was told went wrong. */
function book(withPacks = ours) {
  const errors: JudgeError[] = [];
  return { book: new RuleBook(withPacks, (e) => errors.push(e)), errors };
}
const judge = (b: RuleBook, moves: string[], start = STANDARD_START) => b.judge({ start, moves, eval: null });
const ids = (b: RuleBook, moves: string[]) => judge(b, moves).map((f) => f.rule);
// 1. e4 e5 2. Qh5, which the engine says cost 50 cp: early_queen's to teach.
const queenOut = {
  start: STANDARD_START,
  moves: ["e2e4", "e7e5", "d1h5"],
  eval: { before: 30, after: -20, best: "g1f3" },
};

describe("a book of rules", () => {
  it("is what a session asks", () => {
    const judging: RuleJudge = book().book;
    expect(judging.judge({ start: STANDARD_START, moves: ["e2e4"], eval: null })).toEqual([]);
  });

  it("gives each rule the move breaks by its full id, with what a lesson needs", () => {
    const { book: b } = book();
    expect(b.judge(queenOut)).toEqual([
      {
        rule: "chess-teacher/opening/early_queen",
        packVersion: 4,
        squares: ["h5"],
        facts: {},
        text: { "en-GB": expect.objectContaining({ title: "Develop before you bring the queen out" }) },
        engine: "required",
        maxPerGame: null,
        advice: null,
      },
    ]);
    const start = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 10";
    const castleLater = { start, moves: ["h2h3"], eval: { before: 40, after: 0, best: "e1g1" } };
    expect(b.judge(castleLater)).toMatchObject([
      {
        rule: "chess-teacher/opening/castling_delayed",
        facts: { move_number: { type: "int", value: 10 } },
        maxPerGame: 1,
        advice: { moves: ["e1g1"], margin: 30 },
      },
    ]);
    const hangs = { start: "4k3/8/8/8/4p3/8/8/4K1N1 w - - 0 1", moves: ["g1f3"] };
    expect(b.judge({ ...hangs, eval: { before: 0, after: -250, best: "g1e2" } })).toMatchObject([
      {
        rule: "chess-teacher/material/hanging_piece",
        engine: "required",
        squares: ["f3"],
        facts: { piece: { type: "piece_type", value: "n" }, square: { type: "square", value: "f3" } },
      },
    ]);
  });

  it("gives a loss through an exchange to lost_in_exchanges alone", () => {
    // The pawn stops guarding d4, where two knights attack one that a single knight defends.
    const exchange = { start: "7k/8/8/1n3n2/3N4/4PN2/8/7K w - - 0 1", moves: ["e3e4"] };
    const fired = book().book.judge({ ...exchange, eval: { before: 0, after: -250, best: "h1g1" } });
    expect(fired).toMatchObject([
      {
        rule: "chess-teacher/material/lost_in_exchanges",
        engine: "required",
        squares: ["d4"],
        facts: { lost: { type: "int", value: 3 } },
      },
    ]);
    expect(fired).toHaveLength(1);
  });

  it("gives the moves a rule advises, the legal ones, with the margin the engine must rate them within", () => {
    const { book: b } = book();
    // Both ways to castle are open: the session asks the engine about each.
    const start = "r3k2r/pppqbppp/2npbn2/4p3/4P3/2NPBN2/PPPQBPPP/R3K2R w KQkq - 0 10";
    const both = b.judge({ start, moves: ["h2h3"], eval: { before: 40, after: 0, best: "e1g1" } });
    expect(both.map((f) => [f.rule, f.advice])).toEqual([
      ["chess-teacher/opening/castling_delayed", { moves: ["e1g1", "e1c1"], margin: 30 }],
    ]);
  });

  it("judges each move as a fresh replay would, as the game goes on, back and onto another line", () => {
    const replay = new Replay(STANDARD_START);
    const seen = (f: MoveFacts) => [f.before.fen, f.after.fen, f.move.san, f.history.map((h) => h.san)];
    for (const moves of [
      ["e2e4"],
      ["e2e4", "e7e5", "g1f3"],
      ["e2e4", "e7e5", "g1f3", "b8c6", "f3g5"],
      // Taken back to the second move, and played differently.
      ["e2e4", "e7e5", "d1h5"],
      ["d2d4"],
    ]) {
      expect(seen(replay.judge(moves, null))).toEqual(
        seen(moveFacts({ start: STANDARD_START, moves, eval: null })),
      );
    }
  });

  it("leaves out a rule that fails on a move, says which, and judges the rest", () => {
    const failing = loadPack(
      JSON.stringify({
        pack: "test/failing",
        version: 1,
        primitives: "chess-teacher/primitives@6",
        rules: [
          {
            id: "bad_fact",
            severity: "lesson",
            engine: "ignored",
            when: "move.piece == 'q'",
            facts: { where: { type: "square", value: "dyn('nowhere')" } },
            text: { "en-GB": { title: "t", text: "t {where}" } },
            examples: [
              { moves: ["e2e4"], expect: "quiet" },
              { moves: ["e2e4", "e7e5", "d1h5"], expect: "fires" },
            ],
          },
        ],
      }),
      { examples: false },
    );
    const { book: b, errors } = book([failing, ...ours]);
    expect(b.judge(queenOut).map((f) => f.rule)).toEqual(["chess-teacher/opening/early_queen"]);
    expect(errors).toEqual([
      { rule: "test/failing/bad_fact", error: expect.objectContaining({ code: "eval_error" }) },
    ]);
  });

  it("judges nothing in a game it can't replay, and says so", () => {
    const { book: b, errors } = book();
    expect(ids(b, ["e2e5"])).toEqual([]);
    expect(errors).toEqual([{ rule: null, error: expect.objectContaining({ code: "invalid_input" }) }]);
  });
});
